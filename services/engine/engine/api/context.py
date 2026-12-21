"""Everything a request handler may need, built once at startup."""

from __future__ import annotations

from dataclasses import dataclass

from engine.core.app_config import AppConfig
from engine.core.config import ScoringConfig
from engine.core.jobs import HeavyJobQueue
from engine.core.models import ModelManager
from engine.core.secrets import KeyStore
from engine.db.database import Database
from engine.llm.client import LlmFactory


@dataclass(frozen=True)
class EngineContext:
    app_cfg: AppConfig
    scoring_cfg: ScoringConfig
    token: str
    models: ModelManager
    jobs: HeavyJobQueue
    db: Database
    keys: KeyStore
    llm: LlmFactory  # builds a Claude client from the API key
