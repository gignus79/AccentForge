"""Offline articulation guide for Italian speakers (config/phoneme_tips.toml).

The scorer says what went wrong; this module only picks the matching explanation. It never
judges anything by itself, so it cannot contradict the scorer (PRD §1.1).
"""

from __future__ import annotations

import tomllib
from collections.abc import Sequence
from functools import lru_cache
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field

from engine.core.config import ENGINE_ROOT, Accent, ScoringConfig
from engine.phonetics.results import ErrorType, WordScore

DEFAULT_TIPS_FILE = ENGINE_ROOT / "config" / "phoneme_tips.toml"


class _Frozen(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class Confusion(_Frozen):
    detected: list[str]
    note_it: str


class PhonemeTip(_Frozen):
    id: str
    expected: list[str]
    title_it: str
    keyword: str
    how_it: str
    italian_trap_it: str
    check_it: str | None = None
    minimal_pairs: list[list[str]] = Field(default_factory=lambda: [])
    practice_words: list[str] = Field(default_factory=lambda: [])
    group_id: str | None = None
    deletion_note_it: str | None = None
    accent_notes_it: dict[Accent, str] = Field(default_factory=lambda: {})
    confusion: list[Confusion] = Field(default_factory=lambda: [])


class InsertionTip(_Frozen):
    id: str
    inserted: list[str]
    title_it: str
    note_it: str


class Fallback(_Frozen):
    substitution: str
    deletion: str
    insertion: str
    weak: str


class TipsCatalog(_Frozen):
    fallback: Fallback
    tip: list[PhonemeTip]
    insertion: list[InsertionTip]

    def for_expected(self, phoneme: str) -> PhonemeTip | None:
        return next((t for t in self.tip if phoneme in t.expected), None)

    def for_inserted(self, phoneme: str) -> InsertionTip | None:
        return next((t for t in self.insertion if phoneme in t.inserted), None)


class Advice(BaseModel):
    """What to tell the learner about one scored phoneme."""

    tip_id: str | None  # card of the guide with the full explanation, when there is one
    title_it: str
    advice_it: str
    keyword: str | None


def load_tips(path: Path | None = None) -> TipsCatalog:
    with (path or DEFAULT_TIPS_FILE).open("rb") as f:
        catalog = TipsCatalog.model_validate(tomllib.load(f))
    seen: dict[str, str] = {}
    for tip in catalog.tip:
        for phoneme in tip.expected:
            if phoneme in seen:
                raise ValueError(f"phoneme {phoneme!r} is in two tips: {seen[phoneme]}, {tip.id}")
            seen[phoneme] = tip.id
    return catalog


@lru_cache(maxsize=1)
def default_tips() -> TipsCatalog:
    return load_tips()


def advise(
    catalog: TipsCatalog,
    expected: str | None,
    detected: str | None,
    error_type: ErrorType,
    accent: Accent,
) -> Advice:
    """The most specific explanation available for a scorer finding."""
    fb = catalog.fallback
    if error_type == "insertion" or expected is None:
        ins = catalog.for_inserted(detected or "")
        if ins is None:
            return Advice(
                tip_id=None, title_it="Suono in più", advice_it=fb.insertion, keyword=None
            )
        return Advice(tip_id=ins.id, title_it=ins.title_it, advice_it=ins.note_it, keyword=None)

    tip = catalog.for_expected(expected)
    if tip is None:
        text = (
            fb.deletion
            if error_type == "deletion"
            else fb.substitution
            if error_type == "substitution"
            else fb.weak
        )
        return Advice(tip_id=None, title_it=f"/{expected}/", advice_it=text, keyword=None)

    if error_type == "deletion":
        text = tip.deletion_note_it or f"{fb.deletion} {tip.how_it}"
    else:
        note = next((c.note_it for c in tip.confusion if detected and detected in c.detected), None)
        text = note or tip.how_it
    accent_note = tip.accent_notes_it.get(accent)
    if accent_note:
        text = f"{text} {accent_note}"
    return Advice(tip_id=tip.id, title_it=tip.title_it, advice_it=text, keyword=tip.keyword)


class FocusItem(BaseModel):
    """One sound to fix first, with its offline advice (the interactive correction loop)."""

    word_idx: int
    word: str
    phoneme_idx: int
    expected: str | None
    detected: str | None
    error_type: ErrorType
    score: float
    tip_id: str | None
    title_it: str
    advice_it: str
    keyword: str | None


def build_focus(
    words: Sequence[WordScore],
    cfg: ScoringConfig,
    catalog: TipsCatalog,
    accent: Accent,
    limit: int,
) -> list[FocusItem]:
    """The sounds that cost the most points, worst first, at most one per word and per card.

    A phoneme counts when its word is not green and it is either a detected error or not green
    itself. Priority = points lost times the phoneme weight, so sounds that are critical for
    Italian speakers come first at equal loss.
    """
    ranked: list[tuple[float, FocusItem]] = []
    for w in words:
        if w.color == "green":
            continue
        for p in w.phonemes:
            if p.error_type == "none" and cfg.color(p.score) == "green":
                continue
            advice = advise(catalog, p.expected, p.detected, p.error_type, accent)
            loss = (100.0 - p.score) * cfg.weight(p.expected or "")
            ranked.append(
                (
                    loss,
                    FocusItem(
                        word_idx=w.idx,
                        word=w.word,
                        phoneme_idx=p.idx,
                        expected=p.expected,
                        detected=p.detected,
                        error_type=p.error_type,
                        score=round(p.score, 1),
                        tip_id=advice.tip_id,
                        title_it=advice.title_it,
                        advice_it=advice.advice_it,
                        keyword=advice.keyword,
                    ),
                )
            )
    ranked.sort(key=lambda pair: -pair[0])
    out: list[FocusItem] = []
    used_words: set[int] = set()
    used_tips: set[str] = set()
    for _, item in ranked:
        key = item.tip_id or f"{item.expected}>{item.detected}"
        if item.word_idx in used_words or key in used_tips:
            continue
        used_words.add(item.word_idx)
        used_tips.add(key)
        out.append(item)
        if len(out) == limit:
            break
    return out
