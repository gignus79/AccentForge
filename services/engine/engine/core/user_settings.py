"""User settings (PRD §5.1): defaults from config/app.toml, overrides stored in the database."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel

from engine.core.app_config import UserDefaults, UserLimits
from engine.core.config import Accent

# Kokoro voice ids start with the accent letter: a* = American, b* = British.
_VOICE_PREFIX: dict[Accent, str] = {"en-US": "a", "en-GB": "b"}


class UserSettings(BaseModel):
    accent: Accent
    coach_model: str
    fast_model: str
    explanation_language: Literal["it", "en"]
    tts_speed: float
    tts_voice: dict[Accent, str]
    recording_retention_days: int
    monthly_spend_limit_usd: float  # 0 = no limit
    microphone_device_id: str | None = None  # chosen in the UI (getUserMedia device id)


class UserSettingsUpdate(BaseModel):
    """Partial update: only the fields that are set change."""

    accent: Accent | None = None
    coach_model: str | None = None
    fast_model: str | None = None
    explanation_language: Literal["it", "en"] | None = None
    tts_speed: float | None = None
    tts_voice: dict[Accent, str] | None = None
    recording_retention_days: int | None = None
    monthly_spend_limit_usd: float | None = None
    microphone_device_id: str | None = None


class InvalidSettingError(ValueError):
    pass


def voice_matches(voice: str, accent: Accent) -> None:
    if not voice.startswith(_VOICE_PREFIX[accent]):
        raise InvalidSettingError(f"voice {voice!r} is not a {accent} voice")


def defaults(d: UserDefaults) -> UserSettings:
    return UserSettings.model_validate(d.model_dump())


def validate(s: UserSettings, limits: UserLimits) -> None:
    if s.tts_speed not in limits.tts_speeds:
        raise InvalidSettingError(f"tts_speed must be one of {limits.tts_speeds}")
    if not 1 <= s.recording_retention_days <= limits.max_retention_days:
        raise InvalidSettingError(
            f"recording_retention_days must be between 1 and {limits.max_retention_days}"
        )
    if s.monthly_spend_limit_usd < 0:
        raise InvalidSettingError("monthly_spend_limit_usd must be >= 0")
    for model in (s.coach_model, s.fast_model):
        if not model.strip():
            raise InvalidSettingError("model ids must not be empty")
    for accent, voice in s.tts_voice.items():
        voice_matches(voice, accent)
