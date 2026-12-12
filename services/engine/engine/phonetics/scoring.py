"""Pronunciation scoring: Goodness of Pronunciation on CTC sequence likelihoods.

For every expected phoneme ``p_k`` we compare the CTC log-likelihood of the expected sequence
with the best sequence where ``p_k`` is replaced by a competitor phoneme (or deleted):

    llr_k = log P(expected | audio) - max_c log P(expected[k := c] | audio)

``llr_k > 0`` means the expected phoneme explains the audio better than any alternative; when
it is negative the winning alternative is the *detected* phoneme. This is segmentation free,
so it does not suffer from CTC's peaky one-frame spikes. Forced alignment of the expected
sequence is still used for timing (word boundaries for color-coding and A/B playback).
Insertions (e.g. the Italian epenthetic vowel, "I'm-a going") are proposed by greedy
decoding + Levenshtein and confirmed only if inserting them raises the likelihood.
"""

from __future__ import annotations

import math
import time
from dataclasses import dataclass
from typing import Literal

import torch
from pydantic import BaseModel

from engine.core.audio import Wave, preprocess
from engine.core.config import Accent, ScoreConfig, ScoringConfig
from engine.phonetics import levenshtein
from engine.phonetics.acoustic import AcousticModel
from engine.phonetics.align import forced_align, greedy_decode, sequence_logliks
from engine.phonetics.g2p import G2P, WordPhones
from engine.phonetics.normalize import NORMALIZE_VERSION

# llr reported when no competitor hypothesis is feasible (e.g. audio too short for any)
_LLR_NO_COMPETITOR = 10.0

ErrorType = Literal["none", "substitution", "deletion", "insertion"]
Color = Literal["green", "yellow", "red"]


class PhonemeScore(BaseModel):
    idx: int
    expected: str | None  # None for insertions
    detected: str | None  # None for deletions
    score: float
    llr: float | None
    error_type: ErrorType
    start_ms: int | None
    end_ms: int | None


class WordScore(BaseModel):
    idx: int
    word: str
    score: float
    color: Color
    start_ms: int | None
    end_ms: int | None
    phonemes: list[PhonemeScore]


class Timings(BaseModel):
    preprocess_ms: float
    g2p_ms: float
    acoustic_ms: float
    scoring_ms: float
    total_ms: float


class SentenceScore(BaseModel):
    text: str
    accent: Accent
    overall_score: float
    color: Color
    words: list[WordScore]
    free_decode: list[str]
    duration_ms: int
    scorer_version: str
    timings: Timings


@dataclass(frozen=True)
class _Flat:
    tokens: list[str]
    ids: list[int]
    word_of: list[int]
    # geminates across a word boundary ("want to", "this seat") are spoken as ONE phone:
    # the token is kept once and also reported in the following word
    shared_with: dict[int, int]


def phoneme_score(llr: float, sc: ScoreConfig) -> float:
    return 100.0 / (1.0 + math.exp(-(llr - sc.llr_offset) / sc.llr_scale))


def word_score(phonemes: list[PhonemeScore], cfg: ScoringConfig) -> float:
    """Weighted mean blended with the worst phoneme, minus insertion penalties.

    Pure function of the per-phoneme llr values, so calibration can re-run it offline.
    """
    sc = cfg.score
    real = [p for p in phonemes if p.expected is not None and p.llr is not None]
    inserted = sum(1 for p in phonemes if p.error_type == "insertion")
    if not real:
        return 0.0
    scores = [phoneme_score(p.llr or 0.0, sc) for p in real]
    weights = [cfg.weight(p.expected or "") for p in real]
    mean = sum(s * w for s, w in zip(scores, weights, strict=True)) / sum(weights)
    blended = (1 - sc.min_blend) * mean + sc.min_blend * min(scores)
    return max(0.0, blended - sc.insertion_penalty * inserted)


def scorer_version(cfg: ScoringConfig) -> str:
    return f"{cfg.scorer_version}+n{NORMALIZE_VERSION}"


class Scorer:
    def __init__(self, cfg: ScoringConfig, acoustic: AcousticModel, g2p: G2P) -> None:
        self.cfg = cfg
        self.acoustic = acoustic
        self.g2p = g2p
        vocab = acoustic.vocab
        self._blank = vocab.blank_id
        self._id_to_tok = vocab.id_to_token
        self._competitors = [p for p in cfg.inventory.competitors if p in vocab.token_to_id]

    # ---- helpers -------------------------------------------------------------------------
    def _phoneme_score(self, llr: float) -> float:
        return phoneme_score(llr, self.cfg.score)

    def _flatten(self, words: list[WordPhones], accent: Accent) -> _Flat:
        t2i = self.acoustic.vocab.token_to_id
        tokens: list[str] = []
        word_of: list[int] = []
        shared: dict[int, int] = {}
        for wi, w in enumerate(words):
            for pi, p in enumerate(w.phones):
                tok = self.cfg.map_expected(p, accent)
                if pi == 0 and tokens and tokens[-1] == tok and word_of[-1] != wi:
                    shared[len(tokens) - 1] = wi
                    continue
                tokens.append(tok)
                word_of.append(wi)
        return _Flat(
            tokens=tokens, ids=[t2i[t] for t in tokens], word_of=word_of, shared_with=shared
        )

    def _is_variant_of_neighbour(self, tok: str, flat: _Flat, after: int, accent: Accent) -> bool:
        """An 'inserted' token equal to (or a variant of) an adjacent expected phoneme is just
        the decoder splitting one sound in two (e.g. ɚ + ɹ), not an insertion."""
        for k in (after, after + 1):
            if 0 <= k < len(flat.tokens):
                exp = flat.tokens[k]
                if tok == exp or tok in self.cfg.accepted_variants(exp, accent) or tok in exp:
                    return True
        return False

    def _ms(self, frame: int) -> int:
        return round(frame * self.acoustic.frame_seconds * 1000)

    # ---- main entry ----------------------------------------------------------------------
    def score(self, wav: Wave, text: str, accent: Accent) -> SentenceScore:
        t0 = time.perf_counter()
        sr = self.cfg.acoustic.sample_rate
        audio = preprocess(wav, sr, self.cfg.audio)
        t1 = time.perf_counter()
        words = self.g2p.phonemize(text, accent)
        flat = self._flatten(words, accent)
        t2 = time.perf_counter()
        em = self.acoustic.emissions(audio)
        t3 = time.perf_counter()
        word_scores, free = self._score_emissions(em, words, flat, accent)
        t4 = time.perf_counter()

        overall = sum(w.score for w in word_scores) / len(word_scores) if word_scores else 0.0
        return SentenceScore(
            text=text,
            accent=accent,
            overall_score=round(overall, 1),
            color=self.cfg.color(overall),
            words=word_scores,
            free_decode=free,
            duration_ms=round(len(audio) / sr * 1000),
            scorer_version=scorer_version(self.cfg),
            timings=Timings(
                preprocess_ms=(t1 - t0) * 1000,
                g2p_ms=(t2 - t1) * 1000,
                acoustic_ms=(t3 - t2) * 1000,
                scoring_ms=(t4 - t3) * 1000,
                total_ms=(t4 - t0) * 1000,
            ),
        )

    def _score_emissions(
        self, em: torch.Tensor, words: list[WordPhones], flat: _Flat, accent: Accent
    ) -> tuple[list[WordScore], list[str]]:
        t2i = self.acoustic.vocab.token_to_id
        exp = flat.ids
        n = len(exp)

        # 1. hypotheses: substitutions and deletions at every position
        hyps: list[list[int]] = [exp]
        owners: list[tuple[int, str | None]] = [(-1, None)]
        for k, tok in enumerate(flat.tokens):
            accepted = self.cfg.accepted_variants(tok, accent)
            for c in self._competitors:
                if c == tok or c in accepted:
                    continue
                hyps.append([*exp[:k], t2i[c], *exp[k + 1 :]])
                owners.append((k, c))
            if n > 1:
                hyps.append([*exp[:k], *exp[k + 1 :]])
                owners.append((k, None))

        # 2. insertion candidates from free decoding
        free_spans = greedy_decode(em, self._blank)
        free_tokens = [self._id_to_tok.get(s.token, "?") for s in free_spans]
        ins_candidates: list[tuple[int, str]] = []  # (insert after expected index, token)
        last_ref = -1
        for e in levenshtein.align(flat.tokens, free_tokens):
            if e.a_idx is not None:
                last_ref = e.a_idx
            elif e.b_idx is not None:
                tok = free_tokens[e.b_idx]
                if (
                    tok in t2i
                    and (last_ref, tok) not in ins_candidates
                    and not self._is_variant_of_neighbour(tok, flat, last_ref, accent)
                ):
                    ins_candidates.append((last_ref, tok))
        ins_offset = len(hyps)
        for after, tok in ins_candidates:
            hyps.append([*exp[: after + 1], t2i[tok], *exp[after + 1 :]])

        ll = sequence_logliks(em, hyps, self._blank)
        ll_exp = float(ll[0])

        # 3. per-phoneme llr and detected phoneme
        best: list[tuple[float, str | None]] = [(-math.inf, flat.tokens[k]) for k in range(n)]
        deletion_bias = self.cfg.score.deletion_bias
        for h in range(1, ins_offset):
            k, c = owners[h]
            cand = float(ll[h]) - (deletion_bias if c is None else 0.0)
            if cand > best[k][0]:
                best[k] = (cand, c)

        # 4. timing from forced alignment of the expected sequence
        spans = forced_align(em, exp, self._blank) if n else []

        phonemes_by_word: list[list[PhonemeScore]] = [[] for _ in words]
        for k in range(n):
            best_ll, best_alt = best[k]
            llr = ll_exp - best_ll if math.isfinite(best_ll) else _LLR_NO_COMPETITOR
            score = self._phoneme_score(llr)
            if llr >= 0:
                err: ErrorType = "none"
                detected: str | None = flat.tokens[k]
            elif best_alt is None:
                err, detected = "deletion", None
            else:
                err, detected = "substitution", best_alt
            span = spans[k] if spans else None
            ps = PhonemeScore(
                idx=k,
                expected=flat.tokens[k],
                detected=detected,
                score=round(score, 1),
                llr=round(llr, 3),
                error_type=err,
                start_ms=self._ms(span.start) if span else None,
                end_ms=self._ms(span.end) if span else None,
            )
            phonemes_by_word[flat.word_of[k]].append(ps)
            if k in flat.shared_with:
                phonemes_by_word[flat.shared_with[k]].append(ps)

        # 5. confirmed insertions, attributed to the word of the preceding phoneme
        for i, (after, tok) in enumerate(ins_candidates):
            gain = float(ll[ins_offset + i]) - ll_exp
            if gain < self.cfg.score.insertion_llr_threshold:
                continue
            wi = flat.word_of[after] if after >= 0 else 0
            at = spans[after].end if spans and after >= 0 else None
            phonemes_by_word[wi].append(
                PhonemeScore(
                    idx=after,
                    expected=None,
                    detected=tok,
                    score=0.0,
                    llr=round(-gain, 3),
                    error_type="insertion",
                    start_ms=self._ms(at) if at is not None else None,
                    end_ms=self._ms(at) if at is not None else None,
                )
            )

        # 6. word scores
        out: list[WordScore] = []
        for wi, w in enumerate(words):
            real = [p for p in phonemes_by_word[wi] if p.expected is not None]
            score = word_score(phonemes_by_word[wi], self.cfg)
            starts = [p.start_ms for p in real if p.start_ms is not None]
            ends = [p.end_ms for p in real if p.end_ms is not None]
            out.append(
                WordScore(
                    idx=wi,
                    word=w.word,
                    score=round(score, 1),
                    color=self.cfg.color(score),
                    start_ms=min(starts) if starts else None,
                    end_ms=max(ends) if ends else None,
                    phonemes=sorted(
                        phonemes_by_word[wi], key=lambda p: (p.idx, p.expected is None)
                    ),
                )
            )
        return out, free_tokens
