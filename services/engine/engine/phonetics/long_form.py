"""Scoring of long utterances (conversation turns) in pieces.

The scorer compares the expected phoneme sequence with one alternative per phoneme and
competitor, each over the whole audio: its cost grows with the square of the utterance length.
A 30-second turn is therefore cut into short pieces at the word boundaries given by the ASR
(at pauses when possible); each piece costs as much as a drill sentence. Scores are identical in
kind to drill scores, because every piece goes through the same ``Scorer.score``.
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from typing import Protocol

from engine.core.audio import Wave
from engine.core.config import Accent, ScoringConfig
from engine.phonetics.results import PhonemeScore, SentenceScore, Timings, WordScore
from engine.phonetics.version import scorer_version

_MS = 1000


class TimedWord(Protocol):
    @property
    def word(self) -> str: ...
    @property
    def start_ms(self) -> int: ...
    @property
    def end_ms(self) -> int: ...


class SentenceScorer(Protocol):
    def score(self, wav: Wave, text: str, accent: Accent) -> SentenceScore: ...


def plan_segments(
    words: Sequence[TimedWord], max_words: int, split_gap_ms: int
) -> list[tuple[int, int]]:
    """Word index ranges [start, end) of at most ``max_words`` words, cut at pauses first."""
    if not words:
        return []
    # 1. phrases: runs of words without a pause between them
    phrases: list[tuple[int, int]] = []
    start = 0
    for i in range(1, len(words)):
        if words[i].start_ms - words[i - 1].end_ms >= split_gap_ms:
            phrases.append((start, i))
            start = i
    phrases.append((start, len(words)))

    # 2. a phrase that is too long is cut into near-equal parts
    parts: list[tuple[int, int]] = []
    for a, b in phrases:
        n = b - a
        pieces = math.ceil(n / max_words)
        size = math.ceil(n / pieces)
        parts.extend((i, min(i + size, b)) for i in range(a, b, size))

    # 3. short neighbours are merged again, so every piece has as much context as allowed
    merged: list[tuple[int, int]] = [parts[0]]
    for a, b in parts[1:]:
        la, lb = merged[-1]
        if (lb - la) + (b - a) <= max_words:
            merged[-1] = (la, b)
        else:
            merged.append((a, b))
    return merged


def _bounds_ms(
    words: Sequence[TimedWord], a: int, b: int, pad_ms: int, total_ms: int
) -> tuple[int, int]:
    """Audio range of words [a, b): padded, but never past the middle of the gap to a neighbour."""
    lo = words[a].start_ms - pad_ms
    hi = words[b - 1].end_ms + pad_ms
    if a > 0:
        lo = max(lo, (words[a - 1].end_ms + words[a].start_ms) // 2)
    if b < len(words):
        hi = min(hi, (words[b - 1].end_ms + words[b].start_ms) // 2)
    return max(0, lo), min(total_ms, hi)


def _shift(value: int | None, by: int) -> int | None:
    return None if value is None else value + by


def score_long(
    scorer: SentenceScorer,
    wav: Wave,
    words: Sequence[TimedWord],
    accent: Accent,
    cfg: ScoringConfig,
    *,
    max_words: int,
    split_gap_ms: int,
    pad_ms: int,
) -> SentenceScore:
    """Score ``wav`` against the words the ASR heard; timestamps are on the timeline of ``wav``."""
    sr = cfg.acoustic.sample_rate
    total_ms = round(len(wav) / sr * _MS)
    out_words: list[WordScore] = []
    free: list[str] = []
    timings = Timings(preprocess_ms=0, g2p_ms=0, acoustic_ms=0, scoring_ms=0, total_ms=0)
    phoneme_offset = 0
    for a, b in plan_segments(words, max_words, split_gap_ms):
        lo_ms, hi_ms = _bounds_ms(words, a, b, pad_ms, total_ms)
        piece = wav[lo_ms * sr // _MS : hi_ms * sr // _MS]
        text = " ".join(w.word for w in words[a:b])
        try:
            res = scorer.score(piece, text, accent)
        except ValueError:
            # AlignmentError (a ValueError; not imported here to keep this module free of
            # PyTorch): the ASR heard more words than this stretch of audio can hold.
            continue
        for w in res.words:
            out_words.append(
                WordScore(
                    idx=len(out_words),
                    word=w.word,
                    score=w.score,
                    color=w.color,
                    start_ms=_shift(w.start_ms, lo_ms),
                    end_ms=_shift(w.end_ms, lo_ms),
                    phonemes=[
                        PhonemeScore(
                            idx=p.idx + phoneme_offset,
                            expected=p.expected,
                            detected=p.detected,
                            score=p.score,
                            llr=p.llr,
                            error_type=p.error_type,
                            start_ms=_shift(p.start_ms, lo_ms),
                            end_ms=_shift(p.end_ms, lo_ms),
                        )
                        for p in w.phonemes
                    ],
                )
            )
        phoneme_offset += sum(1 for w in res.words for p in w.phonemes if p.expected is not None)
        free.extend(res.free_decode)
        t = res.timings
        timings = Timings(
            preprocess_ms=timings.preprocess_ms + t.preprocess_ms,
            g2p_ms=timings.g2p_ms + t.g2p_ms,
            acoustic_ms=timings.acoustic_ms + t.acoustic_ms,
            scoring_ms=timings.scoring_ms + t.scoring_ms,
            total_ms=timings.total_ms + t.total_ms,
        )
    overall = sum(w.score for w in out_words) / len(out_words) if out_words else 0.0
    return SentenceScore(
        text=" ".join(w.word for w in words),
        accent=accent,
        overall_score=round(overall, 1),
        color=cfg.color(overall),
        words=out_words,
        free_decode=free,
        duration_ms=total_ms,
        scorer_version=scorer_version(cfg),
        timings=timings,
    )
