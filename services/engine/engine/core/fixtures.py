"""Phase 0 fixture catalogue (sentences + audio file naming)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from engine.core.config import ENGINE_ROOT, Accent

FIXTURES_DIR = ENGINE_ROOT / "tests" / "fixtures" / "audio"
Kind = Literal["kokoro", "synerr", "ok", "err"]


class PhonemeEdit(BaseModel):
    """Synthetic error: in ``word`` replace the first ``from_`` phoneme (Kokoro/misaki symbols,
    or a placeholder) with ``to`` ('' deletes it)."""

    model_config = ConfigDict(populate_by_name=True)
    word: str
    from_: str = Field(alias="from")
    to: str


class FixtureSentence(BaseModel):
    id: str
    category: str
    text: str
    error_words: list[str]
    synthetic_errors: list[PhonemeEdit]
    error_hint_it: str


class FixtureCatalog(BaseModel):
    description: str
    kokoro_voices: dict[Accent, list[str]]
    sentences: list[FixtureSentence]


def load_catalog(path: Path | None = None) -> FixtureCatalog:
    p = path or FIXTURES_DIR / "sentences.json"
    return FixtureCatalog.model_validate(json.loads(p.read_text(encoding="utf-8")))


def accent_slug(accent: Accent) -> str:
    return accent.lower().replace("-", "")


def fixture_path(sentence_id: str, accent: Accent, kind: Kind, tag: str) -> Path:
    """e.g. s01_enus_kokoro_af_heart.wav, s01_engb_ok_1.wav, s01_enus_err_2.wav"""
    return FIXTURES_DIR / f"{sentence_id}_{accent_slug(accent)}_{kind}_{tag}.wav"
