"""Phase 0 go/no-go evaluation.

Scores every fixture WAV, computes the PRD criteria and writes docs/phase0_report.md and
docs/phase0_results.json.  Optional --calibrate sweeps scoring parameters offline (from the
per-phoneme llr values) and prints the best configuration; --asr also measures Whisper.

    uv run --project services/engine python scripts/evaluate_spike.py [--calibrate] [--asr]
"""

from __future__ import annotations

import argparse
import itertools
import json
import logging
import resource
import statistics
import time
import warnings
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path
from typing import cast

from engine.core.audio import load_wav
from engine.core.config import Accent, ScoringConfig, default_scoring_config
from engine.core.fixtures import FixtureSentence, Kind, fixture_path, load_catalog
from engine.phonetics.factory import build_scorer
from engine.phonetics.scoring import SentenceScore, word_score

REPO = Path(__file__).resolve().parents[1]
DOCS = REPO / "docs"
ACCENTS: tuple[Accent, ...] = ("en-US", "en-GB")
USER_TAGS = ("1", "2")

# PRD §10 Phase 0 criteria (hypotheses, to be revised after first results)
CRIT_DETECTION = 0.70
CRIT_FALSE_ALARM = 0.20


@dataclass
class Item:
    sentence: FixtureSentence
    accent: Accent
    kind: Kind
    tag: str
    result: SentenceScore


def error_word_indices(s: FixtureSentence, result: SentenceScore) -> set[int]:
    used: set[int] = set()
    for ew in s.error_words:
        for w in result.words:
            if w.idx not in used and w.word.lower() == ew.lower():
                used.add(w.idx)
                break
    return used


def flagged(score: float, cfg: ScoringConfig) -> bool:
    return cfg.color(score) != "green"


def word_scores_for(item: Item, cfg: ScoringConfig) -> list[float]:
    return [word_score(w.phonemes, cfg) for w in item.result.words]


@dataclass
class Metrics:
    n_clips: int
    mean_overall: float
    word_flag_rate: float  # false alarms (correct audio) or detection (error words)
    n_words: int


def metrics(items: Iterable[Item], cfg: ScoringConfig, error_words_only: bool) -> Metrics | None:
    items = list(items)
    if not items:
        return None
    flags = 0
    total = 0
    overalls: list[float] = []
    for it in items:
        ws = word_scores_for(it, cfg)
        overalls.append(sum(ws) / len(ws))
        idx = (
            error_word_indices(it.sentence, it.result) if error_words_only else set(range(len(ws)))
        )
        for i in idx:
            total += 1
            flags += flagged(ws[i], cfg)
    return Metrics(len(items), statistics.mean(overalls), flags / max(total, 1), total)


def collect(cfg: ScoringConfig) -> tuple[list[Item], list[float], int]:
    scorer = build_scorer(cfg)
    cat = load_catalog()
    items: list[Item] = []
    latencies: list[float] = []
    for accent in ACCENTS:
        for s in cat.sentences:
            voices = cat.kokoro_voices[accent]
            plan: list[tuple[Kind, str]] = [
                *((cast(Kind, "kokoro"), v) for v in voices),
                *((cast(Kind, "synerr"), v) for v in voices),
                *((cast(Kind, "ok"), t) for t in USER_TAGS),
                *((cast(Kind, "err"), t) for t in USER_TAGS),
            ]
            for kind, tag in plan:
                path = fixture_path(s.id, accent, kind, tag)
                if not path.exists():
                    continue
                wav = load_wav(path, cfg.acoustic.sample_rate)
                res = scorer.score(wav, s.text, accent)
                latencies.append(res.timings.total_ms)
                items.append(Item(s, accent, kind, tag, res))
    rss_mb = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss // (1024 * 1024)
    return items, latencies, int(rss_mb)


def evaluate(items: list[Item], cfg: ScoringConfig) -> dict[str, Metrics | None]:
    def sel(kind: Kind, accent: Accent | None = None) -> list[Item]:
        return [i for i in items if i.kind == kind and (accent is None or i.accent == accent)]

    out: dict[str, Metrics | None] = {}
    for acc in (*ACCENTS, None):
        suffix = acc or "all"
        out[f"kokoro_false_alarm[{suffix}]"] = metrics(sel("kokoro", acc), cfg, False)
        out[f"synerr_detection[{suffix}]"] = metrics(sel("synerr", acc), cfg, True)
        out[f"user_false_alarm[{suffix}]"] = metrics(sel("ok", acc), cfg, False)
        out[f"user_detection[{suffix}]"] = metrics(sel("err", acc), cfg, True)
    return out


def calibrate(items: list[Item], cfg: ScoringConfig) -> ScoringConfig:
    """Grid search maximizing detection subject to false alarms <= CRIT_FALSE_ALARM.

    Uses user recordings when present (the real target population), Kokoro otherwise.
    """
    has_user = any(i.kind == "ok" for i in items)
    ok_kind: Kind = "ok" if has_user else "kokoro"
    err_kind: Kind = "err" if has_user else "synerr"
    ok_items = [i for i in items if i.kind == ok_kind]
    err_items = [i for i in items if i.kind == err_kind]
    best: tuple[float, ScoringConfig] | None = None
    grid = itertools.product(
        [-1.0, 0.0, 0.5, 1.0],  # llr_offset
        [1.0, 1.5, 2.0, 3.0],  # llr_scale
        [0.3, 0.5, 0.7],  # min_blend
        [55.0, 60.0, 65.0, 70.0, 75.0],  # green
    )
    for off, scale, blend, green in grid:
        c = cfg.model_copy(
            update={
                "score": cfg.score.model_copy(
                    update={"llr_offset": off, "llr_scale": scale, "min_blend": blend}
                ),
                "thresholds": cfg.thresholds.model_copy(update={"green": green}),
            }
        )
        fa = metrics(ok_items, c, False)
        det = metrics(err_items, c, True)
        if fa is None or det is None or fa.word_flag_rate > CRIT_FALSE_ALARM:
            continue
        objective = det.word_flag_rate - 0.5 * fa.word_flag_rate
        if best is None or objective > best[0]:
            best = (objective, c)
    if best is None:
        print("calibration: no configuration satisfies the false-alarm constraint")
        return cfg
    c = best[1]
    print(
        f"calibration ({ok_kind}/{err_kind}): llr_offset={c.score.llr_offset} "
        f"llr_scale={c.score.llr_scale} min_blend={c.score.min_blend} green={c.thresholds.green}"
    )
    return c


def word_table(items: list[Item], cfg: ScoringConfig, kinds: tuple[Kind, ...]) -> list[str]:
    rows = [
        "| clip | accent | words (score; **bold** = intended error, ⚠ = flagged) |",
        "|---|---|---|",
    ]
    for it in items:
        if it.kind not in kinds:
            continue
        errs = error_word_indices(it.sentence, it.result) if it.kind in ("synerr", "err") else set()
        cells: list[str] = []
        for w, sc in zip(it.result.words, word_scores_for(it, cfg), strict=True):
            txt = f"{w.word} {sc:.0f}" + (" ⚠" if flagged(sc, cfg) else "")
            cells.append(f"**{txt}**" if w.idx in errs else txt)
        rows.append(f"| {it.sentence.id}_{it.kind}_{it.tag} | {it.accent} | {' · '.join(cells)} |")
    return rows


def fmt(m: Metrics | None) -> str:
    if m is None:
        return "n/a (no clips)"
    return f"{m.word_flag_rate:.0%} of {m.n_words} words · mean score {m.mean_overall:.1f} · {m.n_clips} clips"


def write_report(
    items: list[Item],
    cfg: ScoringConfig,
    res: dict[str, Metrics | None],
    latencies: list[float],
    rss_mb: int,
    asr_ms: list[float],
    load_s: float,
) -> str:
    warm = sorted(latencies[1:]) or latencies
    p95 = warm[int(0.95 * (len(warm) - 1))] if warm else 0.0
    kok = res["kokoro_false_alarm[all]"]
    syn = res["synerr_detection[all]"]
    ufa = res["user_false_alarm[all]"]
    udet = res["user_detection[all]"]

    def check(ok: bool | None) -> str:
        return "n/a" if ok is None else ("PASS" if ok else "FAIL")

    c1 = None if kok is None else kok.mean_overall >= cfg.thresholds.green
    c2 = None if udet is None else udet.word_flag_rate >= CRIT_DETECTION
    c3 = None if ufa is None else ufa.word_flag_rate <= CRIT_FALSE_ALARM
    c2s = None if syn is None else syn.word_flag_rate >= CRIT_DETECTION
    c3k = None if kok is None else kok.word_flag_rate <= CRIT_FALSE_ALARM
    lines = [
        "# AccentForge, Fase 0: report spike fonetico",
        "",
        f"Generato automaticamente da `scripts/evaluate_spike.py` il {time.strftime('%Y-%m-%d %H:%M')}.",
        f"Scorer `{items[0].result.scorer_version if items else '?'}`, modello acustico `{cfg.acoustic.model_id}`.",
        f"Parametri: llr_offset={cfg.score.llr_offset}, llr_scale={cfg.score.llr_scale}, "
        f"min_blend={cfg.score.min_blend}, soglie verde={cfg.thresholds.green} / giallo={cfg.thresholds.yellow}.",
        "",
        "## Criteri go/no-go (PRD §10)",
        "",
        "| Criterio | Risultato | Esito |",
        "|---|---|---|",
        f"| Audio Kokoro: media ≥ soglia verde ({cfg.thresholds.green}) | {fmt(kok)} | {check(c1)} |",
        f"| Errori voluti (registrazioni utente) segnalati ≥ {CRIT_DETECTION:.0%} | {fmt(udet)} | {check(c2)} |",
        f"| Falsi allarmi su registrazioni utente corrette ≤ {CRIT_FALSE_ALARM:.0%} | {fmt(ufa)} | {check(c3)} |",
        f"| *Proxy:* errori sintetici Kokoro segnalati ≥ {CRIT_DETECTION:.0%} | {fmt(syn)} | {check(c2s)} |",
        f"| *Proxy:* falsi allarmi su Kokoro ≤ {CRIT_FALSE_ALARM:.0%} | {fmt(kok)} | {check(c3k)} |",
        "",
        "## Per accento",
        "",
        *[f"- `{k}`: {fmt(v)}" for k, v in res.items() if not k.endswith("[all]")],
        "",
        "## Latenza e memoria",
        "",
        f"- Caricamento scorer (modello + warmup): {load_s:.1f} s",
        f"- Scoring per frase (a caldo): mediana {statistics.median(warm):.0f} ms, p95 {p95:.0f} ms"
        if warm
        else "- n/a",
        f"- Whisper large-v3-turbo per frase: mediana {statistics.median(asr_ms):.0f} ms"
        if asr_ms
        else "- Whisper: non misurato (usa --asr)",
        f"- RSS di picco del processo: {rss_mb} MB",
        "",
        "## Dettaglio parole",
        "",
        *word_table(items, cfg, ("kokoro", "synerr", "ok", "err")),
        "",
    ]
    return "\n".join(lines)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--calibrate", action="store_true")
    ap.add_argument("--asr", action="store_true")
    ap.add_argument("--model", help="override acoustic model id (compare alternatives, PRD §3.4)")
    ap.add_argument("--out", default="phase0", help="report file prefix in docs/")
    args = ap.parse_args()
    warnings.filterwarnings("ignore")
    logging.disable(logging.WARNING)

    cfg = default_scoring_config()
    if args.model:
        cfg = cfg.model_copy(
            update={"acoustic": cfg.acoustic.model_copy(update={"model_id": args.model})}
        )
    t = time.perf_counter()
    items, latencies, rss = collect(cfg)
    load_s = time.perf_counter() - t - sum(latencies) / 1000
    if args.calibrate:
        cfg = calibrate(items, cfg)

    asr_ms: list[float] = []
    if args.asr:
        from engine.asr.whisper import WhisperASR

        asr = WhisperASR(cfg.asr)
        asr.warmup()
        for it in items[:20]:
            wav = load_wav(
                fixture_path(it.sentence.id, it.accent, it.kind, it.tag), cfg.acoustic.sample_rate
            )
            t0 = time.perf_counter()
            asr.transcribe(wav)
            asr_ms.append((time.perf_counter() - t0) * 1000)
        rss = max(rss, resource.getrusage(resource.RUSAGE_SELF).ru_maxrss // (1024 * 1024))

    res = evaluate(items, cfg)
    DOCS.mkdir(exist_ok=True)
    (DOCS / f"{args.out}_report.md").write_text(
        write_report(items, cfg, res, latencies, int(rss), asr_ms, load_s), encoding="utf-8"
    )
    (DOCS / f"{args.out}_results.json").write_text(
        json.dumps(
            [
                {
                    "id": i.sentence.id,
                    "accent": i.accent,
                    "kind": i.kind,
                    "tag": i.tag,
                    **i.result.model_dump(),
                }
                for i in items
            ],
            ensure_ascii=False,
            indent=1,
        ),
        encoding="utf-8",
    )
    for k, v in res.items():
        print(f"{k:32s} {fmt(v)}")
    print(f"latency median {statistics.median(latencies):.0f} ms; rss {rss} MB; asr {asr_ms[:3]}")
    print(f"report: {DOCS / f'{args.out}_report.md'}")


if __name__ == "__main__":
    main()
