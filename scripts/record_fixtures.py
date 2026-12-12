"""Registrazione guidata delle fixture utente per lo spike di Fase 0.

Per ogni frase registra 2 versioni corrette (ok_1, ok_2) e 2 con l'errore voluto (err_1, err_2).
Dopo ogni registrazione mostra subito i colori dello scorer, così puoi verificare che l'errore
sia davvero "passato". Va eseguito in un terminale interattivo:

    make record ACCENT=en-US            # oppure en-GB
    make record ACCENT=en-US ARGS="--device 'Microfono di iPhone'"
    uv run --project services/engine python scripts/record_fixtures.py --list-devices
"""

from __future__ import annotations

import argparse
import logging
import re
import shutil
import subprocess
import sys
import warnings
from pathlib import Path
from typing import TYPE_CHECKING, cast

from engine.core.audio import load_wav
from engine.core.config import Accent, ScoringConfig, default_scoring_config
from engine.core.fixtures import FixtureSentence, Kind, fixture_path, load_catalog

if TYPE_CHECKING:
    from engine.phonetics.scoring import Scorer

MAX_SECONDS = 15
_DEVICE_RE = re.compile(r"\[(\d+)\] (.+)$")


def list_audio_devices() -> list[tuple[int, str]]:
    proc = subprocess.run(
        ["ffmpeg", "-hide_banner", "-f", "avfoundation", "-list_devices", "true", "-i", ""],
        capture_output=True,
        text=True,
        check=False,
    )
    out: list[tuple[int, str]] = []
    in_audio = False
    for line in proc.stderr.splitlines():
        if "audio devices" in line:
            in_audio = True
            continue
        m = _DEVICE_RE.search(line)
        if in_audio and m:
            out.append((int(m.group(1)), m.group(2).strip()))
    return out


def pick_device(name: str) -> tuple[int, str]:
    devices = list_audio_devices()
    for idx, dev in devices:
        if name.lower() in dev.lower():
            return idx, dev
    names = ", ".join(d for _, d in devices)
    sys.exit(f"Microfono '{name}' non trovato. Disponibili: {names}")


def record(path: Path, device: int) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-f", "avfoundation",
        "-i", f":{device}", "-t", str(MAX_SECONDS), "-ac", "1", "-ar", "16000",
        "-sample_fmt", "s16", "-y", str(path),
    ]  # fmt: skip
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    input(f"  ● REC (max {MAX_SECONDS}s) ... premi Invio per fermare ")
    if proc.poll() is None and proc.stdin is not None:
        proc.stdin.write(b"q")
        proc.stdin.flush()
    proc.wait()


def play(path: Path) -> None:
    if path.exists() and shutil.which("afplay"):
        subprocess.run(["afplay", str(path)], check=False)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    ap.add_argument("--accent", choices=["en-US", "en-GB"], default="en-US")
    ap.add_argument("--device", default="MacBook Pro", help="parte del nome del microfono")
    ap.add_argument("--list-devices", action="store_true")
    ap.add_argument("--only", help="solo questi id frase, es. s01,s05")
    ap.add_argument("--redo", action="store_true", help="registra anche le clip già presenti")
    ap.add_argument("--no-score", action="store_true", help="non mostrare il punteggio")
    args = ap.parse_args()
    if args.list_devices:
        for idx, dev in list_audio_devices():
            print(f"[{idx}] {dev}")
        return
    if not shutil.which("ffmpeg"):
        sys.exit("ffmpeg non trovato (brew install ffmpeg)")

    accent = cast(Accent, args.accent)
    dev_idx, dev_name = pick_device(args.device)
    cat = load_catalog()
    only = set(args.only.split(",")) if args.only else None
    sentences = [s for s in cat.sentences if only is None or s.id in only]
    ref_voice = cat.kokoro_voices[accent][0]

    scorer: Scorer | None = None
    if not args.no_score:
        warnings.filterwarnings("ignore")
        logging.disable(logging.WARNING)
        print("Carico lo scorer (circa 15 s)...")
        from engine.phonetics.factory import build_scorer

        scorer = build_scorer()
    cfg = default_scoring_config()

    print(f"\nMicrofono: [{dev_idx}] {dev_name} · accento {accent}")
    print("Al primo avvio macOS chiederà il permesso al microfono per il terminale.\n")
    plan: list[tuple[Kind, str]] = [("ok", "1"), ("ok", "2"), ("err", "1"), ("err", "2")]
    for s in sentences:
        for kind, tag in plan:
            path = fixture_path(s.id, accent, kind, tag)
            if path.exists() and not args.redo:
                continue
            _record_one(s, accent, kind, tag, path, dev_idx, ref_voice, scorer, cfg)
    print("\nFatto. Ora: make spike")


def _record_one(
    s: FixtureSentence,
    accent: Accent,
    kind: Kind,
    tag: str,
    path: Path,
    device: int,
    ref_voice: str,
    scorer: Scorer | None,
    cfg: ScoringConfig,
) -> None:
    print("─" * 72)
    print(f"{s.id} [{s.category}] {'CORRETTA' if kind == 'ok' else 'CON ERRORE'} #{tag}")
    print(f'  "{s.text}"')
    if kind == "err":
        print(f"  Errore da fare: {s.error_hint_it}")
    else:
        print("  Pronunciala al meglio, con naturalezza.")
    while True:
        choice = input("  [Invio] registra · [a] ascolta modello · [s] salta: ").strip().lower()
        if choice == "a":
            play(fixture_path(s.id, accent, "kokoro", ref_voice))
            continue
        if choice == "s":
            return
        record(path, device)
        if scorer is not None and path.exists():
            res = scorer.score(load_wav(path, cfg.acoustic.sample_rate), s.text, accent)
            colors = {"green": "\033[32m", "yellow": "\033[33m", "red": "\033[31m"}
            words = " ".join(f"{colors[w.color]}{w.word}\033[0m" for w in res.words)
            print(f"  → {words}  ({res.overall_score:.0f})")
        again = input("  [Invio] tieni · [r] rifai · [p] riascolta: ").strip().lower()
        if again == "p":
            play(path)
            again = input("  [Invio] tieni · [r] rifai: ").strip().lower()
        if again != "r":
            return


if __name__ == "__main__":
    main()
