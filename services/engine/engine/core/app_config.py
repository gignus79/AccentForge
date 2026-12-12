"""Engine runtime configuration (server, paths, startup), loaded from config/app.toml."""

from __future__ import annotations

import os
import tomllib
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict

from engine.core.config import ENGINE_ROOT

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


class ModelsConfig(_Frozen):
    prewarm: bool
    prewarm_order: list[Component]


class AppConfig(_Frozen):
    server: ServerConfig
    paths: PathsConfig
    models: ModelsConfig


def load_app_config(path: Path | None = None) -> AppConfig:
    with (path or DEFAULT_APP_CONFIG).open("rb") as f:
        return AppConfig.model_validate(tomllib.load(f))


@lru_cache(maxsize=1)
def default_app_config() -> AppConfig:
    return load_app_config()
