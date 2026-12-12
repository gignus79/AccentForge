"""Build a ready Scorer from configuration."""

from __future__ import annotations

from engine.core.config import ScoringConfig, default_scoring_config
from engine.phonetics.acoustic import AcousticModel
from engine.phonetics.g2p import EspeakG2P
from engine.phonetics.scoring import Scorer


def build_scorer(cfg: ScoringConfig | None = None, warmup: bool = True) -> Scorer:
    cfg = cfg or default_scoring_config()
    acoustic = AcousticModel(cfg.acoustic)
    if warmup:
        acoustic.warmup()
    return Scorer(cfg, acoustic, EspeakG2P(acoustic.vocab.tokens))
