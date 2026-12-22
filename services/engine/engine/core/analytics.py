"""Weak-point statistics (PRD §5.4): pure aggregation of stored scorer results.

Only observations of one scorer version are ever mixed: scores of different versions are not
comparable (PRD §3.5). Sounds are grouped by card of the articulation guide, so that variants of
the same sound (ɜː and ɜ, ə and ɐ) count together and the learner sees one entry per sound.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta

from pydantic import BaseModel

from engine.core.timeutil import local_day
from engine.phonetics.tips import TipsCatalog

_MIN_HALF = 2  # observations needed in each half of the period to report a change


@dataclass(frozen=True)
class Observation:
    """One scored phoneme of one attempt."""

    attempt_id: int
    created_at: datetime
    word: str
    expected: str | None  # None = insertion
    detected: str | None
    score: float
    error_type: str


class ConfusionCount(BaseModel):
    detected: str | None  # None = the sound was dropped
    count: int


class TrendPoint(BaseModel):
    day: str  # local date, YYYY-MM-DD
    mean_score: float
    count: int


class SoundStat(BaseModel):
    key: str  # card id of the guide, or the phoneme itself when it has no card
    tip_id: str | None
    title_it: str
    keyword: str | None
    group_id: str | None  # curated sentence group that trains it
    phonemes: list[str]
    count: int
    mean_score: float
    error_count: int
    error_rate: float
    confusions: list[ConfusionCount]
    examples: list[str]  # words where it scored worst
    trend: list[TrendPoint]
    change: float | None  # recent half of the period minus the older half; None = too few data


class InsertionStat(BaseModel):
    key: str
    tip_id: str | None
    title_it: str
    count: int
    examples: list[str]


def _mean(values: Sequence[float]) -> float:
    return round(sum(values) / len(values), 1)


def sound_stats(
    observations: Sequence[Observation],
    catalog: TipsCatalog,
    *,
    min_observations: int,
    max_confusions: int,
    max_examples: int,
) -> list[SoundStat]:
    """One entry per sound with enough observations, weakest first."""
    groups: dict[str, list[Observation]] = defaultdict(list)
    for o in observations:
        if o.expected is None:
            continue
        tip = catalog.for_expected(o.expected)
        groups[tip.id if tip else o.expected].append(o)

    out: list[SoundStat] = []
    for key, obs in groups.items():
        if len(obs) < min_observations:
            continue
        tip = next((t for t in catalog.tip if t.id == key), None)
        errors = [o for o in obs if o.error_type != "none"]
        confusions = Counter(o.detected for o in errors)
        worst_words: dict[str, float] = {}
        for o in sorted(obs, key=lambda o: o.score):
            worst_words.setdefault(o.word.lower(), o.score)
        by_day: dict[str, list[float]] = defaultdict(list)
        for o in obs:
            by_day[local_day(o.created_at)].append(o.score)
        ordered = sorted(obs, key=lambda o: o.created_at)
        half = len(ordered) // 2
        change = (
            round(
                _mean([o.score for o in ordered[half:]]) - _mean([o.score for o in ordered[:half]]),
                1,
            )
            if half >= _MIN_HALF
            else None
        )
        out.append(
            SoundStat(
                key=key,
                tip_id=tip.id if tip else None,
                title_it=tip.title_it if tip else f"/{key}/",
                keyword=tip.keyword if tip else None,
                group_id=tip.group_id if tip else None,
                phonemes=sorted({o.expected for o in obs if o.expected}),
                count=len(obs),
                mean_score=_mean([o.score for o in obs]),
                error_count=len(errors),
                error_rate=round(len(errors) / len(obs), 3),
                confusions=[
                    ConfusionCount(detected=d, count=c)
                    for d, c in confusions.most_common(max_confusions)
                ],
                examples=list(worst_words)[:max_examples],
                trend=[
                    TrendPoint(day=d, mean_score=_mean(v), count=len(v))
                    for d, v in sorted(by_day.items())
                ],
                change=change,
            )
        )
    out.sort(key=lambda s: (s.mean_score, -s.count))
    return out


def insertion_stats(
    observations: Sequence[Observation], catalog: TipsCatalog, max_examples: int
) -> list[InsertionStat]:
    groups: dict[str, list[Observation]] = defaultdict(list)
    for o in observations:
        if o.expected is not None or o.detected is None:
            continue
        tip = catalog.for_inserted(o.detected)
        groups[tip.id if tip else o.detected].append(o)
    out: list[InsertionStat] = []
    for key, obs in groups.items():
        tip = next((t for t in catalog.insertion if t.id == key), None)
        out.append(
            InsertionStat(
                key=key,
                tip_id=tip.id if tip else None,
                title_it=tip.title_it if tip else f"/{key}/ aggiunto",
                count=len(obs),
                examples=list(dict.fromkeys(o.word.lower() for o in obs))[:max_examples],
            )
        )
    out.sort(key=lambda s: -s.count)
    return out


def streak_days(days: Sequence[str], today: date) -> int:
    """Consecutive practice days ending today (or yesterday, if today has no practice yet)."""
    practised = set(days)
    cursor = today if today.isoformat() in practised else today - timedelta(days=1)
    streak = 0
    while cursor.isoformat() in practised:
        streak += 1
        cursor -= timedelta(days=1)
    return streak
