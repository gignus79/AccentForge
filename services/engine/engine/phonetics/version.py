"""Scorer version string, importable without loading PyTorch."""

from __future__ import annotations

from engine.core.config import ScoringConfig
from engine.phonetics.normalize import NORMALIZE_VERSION


def scorer_version(cfg: ScoringConfig) -> str:
    return f"{cfg.scorer_version}+n{NORMALIZE_VERSION}"
