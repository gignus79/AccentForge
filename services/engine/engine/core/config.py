"""Engine configuration loaded from TOML. No magic numbers in code: everything tunable lives here."""

from __future__ import annotations

import tomllib
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

ENGINE_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_SCORING_CONFIG = ENGINE_ROOT / "config" / "scoring.toml"

Accent = Literal["en-US", "en-GB"]


class _Frozen(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class AcousticConfig(_Frozen):
    model_id: str
    device: Literal["auto", "mps", "cpu"] = "auto"
    sample_rate: int = 16000


class AsrConfig(_Frozen):
    model_id: str
    language: str = "en"


class AudioConfig(_Frozen):
    max_seconds_drill: float
    trim_silence_db: float
    target_peak: float


class ScoreConfig(_Frozen):
    llr_offset: float
    llr_scale: float
    min_blend: float = Field(ge=0.0, le=1.0)
    insertion_penalty: float
    insertion_llr_threshold: float
    deletion_bias: float = 0.0
    default_phoneme_weight: float


class Thresholds(_Frozen):
    green: float
    yellow: float


class Inventory(_Frozen):
    english: list[str]
    italian: list[str]

    @property
    def competitors(self) -> list[str]:
        seen: dict[str, None] = {}
        for p in [*self.english, *self.italian]:
            seen.setdefault(p, None)
        return list(seen)


class ScoringConfig(_Frozen):
    scorer_version: str
    acoustic: AcousticConfig
    asr: AsrConfig
    audio: AudioConfig
    score: ScoreConfig
    thresholds: Thresholds
    weights: dict[str, float]
    inventory: Inventory
    equivalents: dict[str, dict[str, list[str]]] = Field(default_factory=lambda: {})
    expected_map: dict[str, dict[str, str]] = Field(default_factory=lambda: {})

    def map_expected(self, phoneme: str, accent: Accent) -> str:
        return self.expected_map.get(accent, {}).get(phoneme, phoneme)

    def accepted_variants(self, phoneme: str, accent: Accent) -> frozenset[str]:
        common = self.equivalents.get("common", {}).get(phoneme, [])
        specific = self.equivalents.get(accent, {}).get(phoneme, [])
        return frozenset([*common, *specific])

    def weight(self, phoneme: str) -> float:
        return self.weights.get(phoneme, self.score.default_phoneme_weight)

    def color(self, score: float) -> Literal["green", "yellow", "red"]:
        if score >= self.thresholds.green:
            return "green"
        if score >= self.thresholds.yellow:
            return "yellow"
        return "red"


def load_scoring_config(path: Path | None = None) -> ScoringConfig:
    with (path or DEFAULT_SCORING_CONFIG).open("rb") as f:
        return ScoringConfig.model_validate(tomllib.load(f))


@lru_cache(maxsize=1)
def default_scoring_config() -> ScoringConfig:
    return load_scoring_config()
