"""Fluency metrics from word timestamps (PRD §3.6): pure functions, no ML imports.

Speaking rate, pauses, fillers and repetitions come from the ASR word timestamps. In the drill the
transcript is also compared with the target sentence to find skipped or added words (PRD §3.2):
that is the only use of the transcript there, the pronunciation score never depends on it.
"""

from __future__ import annotations

import itertools
import re
from collections.abc import Sequence
from typing import Literal, Protocol

from pydantic import BaseModel

from engine.core.app_config import FluencyConfig
from engine.phonetics import levenshtein

_MS_PER_MINUTE = 60_000
_WORD_RE = re.compile(r"[a-z0-9]+(?:'[a-z]+)*")

Pace = Literal["slow", "ok", "fast"]


class TimedWord(Protocol):
    @property
    def word(self) -> str: ...
    @property
    def start_ms(self) -> int: ...
    @property
    def end_ms(self) -> int: ...


class Pause(BaseModel):
    after_word_idx: int  # the pause follows this word of the transcript
    start_ms: int
    end_ms: int
    duration_ms: int


class FluencyMetrics(BaseModel):
    word_count: int
    duration_ms: int  # first word start to last word end
    speech_ms: int  # duration without the pauses
    wpm: float  # words per minute over the whole duration
    articulation_wpm: float  # words per minute of actual speech (pauses excluded)
    pace: Pace
    pause_count: int
    pause_ms_total: int
    longest_pause_ms: int
    long_pause_count: int
    pauses: list[Pause]
    filler_count: int
    fillers: list[str]
    repetition_count: int
    repetitions: list[str]


class WordCheck(BaseModel):
    """Target sentence vs what the ASR heard: skipped and added words only."""

    missing: list[str]  # words of the target the ASR did not hear
    extra: list[str]  # words heard that are not in the target (fillers excluded)


def normalize_word(word: str) -> str:
    m = _WORD_RE.search(word.lower().replace("’", "'"))
    return m.group(0) if m else ""


def _rate(words: int, ms: int) -> float:
    return round(words * _MS_PER_MINUTE / ms, 1) if ms > 0 else 0.0


def compute_fluency(words: Sequence[TimedWord], cfg: FluencyConfig) -> FluencyMetrics:
    fillers_set = frozenset(cfg.fillers)
    norm = [normalize_word(w.word) for w in words]
    timed = [(n, w) for n, w in zip(norm, words, strict=True) if n]

    pauses: list[Pause] = []
    for i in range(1, len(timed)):
        gap = timed[i][1].start_ms - timed[i - 1][1].end_ms
        if gap >= cfg.pause_min_ms:
            pauses.append(
                Pause(
                    after_word_idx=i - 1,
                    start_ms=timed[i - 1][1].end_ms,
                    end_ms=timed[i][1].start_ms,
                    duration_ms=gap,
                )
            )

    fillers = [n for n, _ in timed if n in fillers_set]
    content = [n for n, _ in timed if n not in fillers_set]
    # "I I think", "the the": an immediate repeat of the same word is a restart.
    repetitions = [a for a, b in itertools.pairwise(content) if a == b]

    duration = timed[-1][1].end_ms - timed[0][1].start_ms if timed else 0
    pause_total = sum(p.duration_ms for p in pauses)
    speech = max(0, duration - pause_total)
    wpm = _rate(len(content), duration)
    pace: Pace = "slow" if wpm < cfg.wpm_slow else "fast" if wpm > cfg.wpm_fast else "ok"
    return FluencyMetrics(
        word_count=len(content),
        duration_ms=duration,
        speech_ms=speech,
        wpm=wpm,
        articulation_wpm=_rate(len(content), speech),
        pace=pace if content else "ok",
        pause_count=len(pauses),
        pause_ms_total=pause_total,
        longest_pause_ms=max((p.duration_ms for p in pauses), default=0),
        long_pause_count=sum(p.duration_ms >= cfg.long_pause_ms for p in pauses),
        pauses=pauses,
        filler_count=len(fillers),
        fillers=fillers,
        repetition_count=len(repetitions),
        repetitions=repetitions,
    )


def check_words(target: Sequence[str], heard: Sequence[str], cfg: FluencyConfig) -> WordCheck:
    """Words of ``target`` missing from ``heard`` and words added, by Levenshtein alignment."""
    fillers_set = frozenset(cfg.fillers)
    ref = [n for n in (normalize_word(w) for w in target) if n]
    hyp = [n for n in (normalize_word(w) for w in heard) if n and n not in fillers_set]
    missing: list[str] = []
    extra: list[str] = []
    for edit in levenshtein.align(ref, hyp):
        if edit.op == "del" and edit.a_idx is not None:
            missing.append(ref[edit.a_idx])
        elif edit.op == "ins" and edit.b_idx is not None:
            extra.append(hyp[edit.b_idx])
        # a substitution is a mispronounced word the ASR misheard: the scorer judges it
    return WordCheck(missing=missing, extra=extra)
