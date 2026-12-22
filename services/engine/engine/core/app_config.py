"""Engine runtime configuration (server, paths, startup), loaded from config/app.toml."""

from __future__ import annotations

import os
import tomllib
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict

from engine.core.config import ENGINE_ROOT, Accent

DEFAULT_APP_CONFIG = ENGINE_ROOT / "config" / "app.toml"
DATA_DIR_ENV = "ACCENTFORGE_DATA_DIR"

Component = Literal["scorer", "tts", "asr"]


class _Frozen(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class ServerConfig(_Frozen):
    host: str
    token_header: str
    token_bytes: int
    cors_origins: list[str]
    parent_poll_seconds: float
    log_level: str


class PathsConfig(_Frozen):
    data_dir: str

    def resolved_data_dir(self) -> Path:
        override = os.environ.get(DATA_DIR_ENV)
        return Path(override or self.data_dir).expanduser()


class DownloadSpec(_Frozen):
    patterns: list[str]  # files of the Hugging Face repository to fetch


class ModelsConfig(_Frozen):
    prewarm: bool
    prewarm_order: list[Component]
    download: dict[Component, DownloadSpec]


class StorageConfig(_Frozen):
    db_file: str
    recordings_dir: str
    tts_cache_dir: str


class KeychainConfig(_Frozen):
    service: str
    account: str


class UserDefaults(_Frozen):
    accent: Accent
    coach_model: str
    fast_model: str
    explanation_language: Literal["it", "en"]
    tts_speed: float
    tts_voice: dict[Accent, str]
    recording_retention_days: int
    monthly_spend_limit_usd: float


class UserLimits(_Frozen):
    tts_speeds: list[float]
    max_retention_days: int


class DrillConfig(_Frozen):
    max_words: int
    min_seconds: float
    min_peak_dbfs: float
    max_user_text_chars: int
    max_focus: int
    mastery_streak: int


class FluencyConfig(_Frozen):
    pause_min_ms: int
    long_pause_ms: int
    fillers: list[str]
    wpm_slow: float
    wpm_fast: float


class ConversationConfig(_Frozen):
    max_seconds: float
    min_seconds: float
    min_peak_dbfs: float
    max_text_chars: int
    custom_prompt_max_chars: int
    history_max_turns: int
    history_keep_turns: int
    tts_min_sentence_chars: int
    score_max_words: int
    score_split_gap_ms: int
    score_pad_ms: int
    practice_phonemes: int
    min_phoneme_observations: int


class AnalyticsConfig(_Frozen):
    default_days: int
    max_days: int
    min_phoneme_observations: int
    max_phonemes: int
    max_confusions: int
    max_examples: int
    recovery_phonemes: int
    recovery_sentences: int
    history_page_size: int


class TtsConfig(_Frozen):
    max_chars: int
    sample_rate: int
    cache_version: str


Effort = Literal["low", "medium", "high", "xhigh", "max"]


class TokenPrice(_Frozen):
    """USD per million tokens."""

    input: float
    output: float
    cache_read: float
    cache_write: float


class DrillFeedbackLlmConfig(_Frozen):
    max_tokens: int
    effort: Effort
    max_issues: int
    max_tip_words: int
    max_candidates: int


class TextLlmConfig(_Frozen):
    max_tokens: int
    effort: Effort


class TurnAnalysisLlmConfig(_Frozen):
    max_tokens: int
    effort: Effort
    max_issues: int
    max_pronunciation: int
    max_words: int
    max_candidates: int


class SessionSummaryLlmConfig(_Frozen):
    max_tokens: int
    effort: Effort
    max_points: int
    max_words: int


class DrillGenerationLlmConfig(_Frozen):
    max_tokens: int
    effort: Effort
    max_count: int
    default_count: int


class LlmConfig(_Frozen):
    max_retries: int
    timeout_seconds: float
    fallback_beta: str
    fallback_models: list[str]
    spend_warning_fraction: float
    drill_feedback: DrillFeedbackLlmConfig
    conversation_reply: TextLlmConfig
    conversation_opening: TextLlmConfig
    turn_analysis: TurnAnalysisLlmConfig
    session_summary: SessionSummaryLlmConfig
    history_summary: TextLlmConfig
    drill_generation: DrillGenerationLlmConfig
    prices: dict[str, TokenPrice]
    unknown_model_price: TokenPrice

    def price(self, model: str) -> TokenPrice:
        return self.prices.get(model, self.unknown_model_price)


class AppConfig(_Frozen):
    server: ServerConfig
    paths: PathsConfig
    models: ModelsConfig
    storage: StorageConfig
    keychain: KeychainConfig
    user_defaults: UserDefaults
    user_limits: UserLimits
    drill: DrillConfig
    fluency: FluencyConfig
    conversation: ConversationConfig
    analytics: AnalyticsConfig
    tts: TtsConfig
    llm: LlmConfig

    def data_path(self, relative: str) -> Path:
        return self.paths.resolved_data_dir() / relative


def load_app_config(path: Path | None = None) -> AppConfig:
    with (path or DEFAULT_APP_CONFIG).open("rb") as f:
        return AppConfig.model_validate(tomllib.load(f))


@lru_cache(maxsize=1)
def default_app_config() -> AppConfig:
    return load_app_config()
