"""Scoring result models (the API contract), importable without loading PyTorch."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel

from engine.core.config import Accent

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
