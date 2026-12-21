"""Drill sentences (PRD §5.2): the curated set in config/drill_sentences.toml and the splitting of
user-pasted text into drillable sentences."""

from __future__ import annotations

import math
import re
import tomllib
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict

from engine.core.config import ENGINE_ROOT
from engine.phonetics.g2p import tokenize_words

DEFAULT_SENTENCES_FILE = ENGINE_ROOT / "config" / "drill_sentences.toml"

Level = Literal["A2", "B1", "B2", "C1"]

_SENTENCE_END = re.compile(r"(?<=[.!?;:])\s+|\n+")


class _Frozen(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class CuratedSentence(_Frozen):
    text: str
    level: Level


class SentenceGroup(_Frozen):
    id: str
    label_it: str
    target_phonemes: list[str]
    sentences: list[CuratedSentence]


class _CuratedFile(_Frozen):
    group: list[SentenceGroup]


def load_curated(path: Path | None = None) -> list[SentenceGroup]:
    with (path or DEFAULT_SENTENCES_FILE).open("rb") as f:
        return _CuratedFile.model_validate(tomllib.load(f)).group


@lru_cache(maxsize=1)
def default_curated() -> list[SentenceGroup]:
    return load_curated()


def _chunks(sentence: str, max_words: int) -> list[str]:
    """Split one sentence into near-equal pieces of at most max_words words."""
    tokens = sentence.split()
    counts = [len(tokenize_words(t)) for t in tokens]
    total = sum(counts)
    if total == 0:
        return []
    target = math.ceil(total / math.ceil(total / max_words))
    out: list[list[str]] = [[]]
    n = 0
    for tok, c in zip(tokens, counts, strict=True):
        if n + c > target and n > 0:
            out.append([])
            n = 0
        out[-1].append(tok)
        n += c
    return [" ".join(chunk) for chunk in out]


def split_user_text(text: str, max_words: int) -> list[str]:
    """Pasted text → sentences of 1..max_words words, in order, without duplicates."""
    pieces: list[str] = []
    for sentence in _SENTENCE_END.split(text):
        for chunk in _chunks(" ".join(sentence.split()), max_words):
            if chunk not in pieces:
                pieces.append(chunk)
    return pieces
