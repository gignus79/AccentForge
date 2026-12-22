"""Small helpers shared by the routers."""

from __future__ import annotations

from functools import lru_cache
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel

from engine.api.context import EngineContext
from engine.core.app_config import Component
from engine.core.models import ComponentNotReadyError
from engine.core.user_settings import UserSettings
from engine.db.settings_repo import load_settings
from engine.db.usage_repo import spend_status
from engine.llm.client import FailureReason, LlmError, StructuredLlm
from engine.llm.coaching import UNAVAILABLE_MESSAGES
from engine.phonetics.g2p import G2P, EspeakG2P
from engine.phonetics.vocab import load_vocab


def require_component(ctx: EngineContext, name: Component) -> object:
    """The loaded component, or 503 with its status so the UI can say why it must wait."""
    try:
        return ctx.models.get(name)
    except ComponentNotReadyError as exc:
        if exc.status == "not_loaded":  # downloaded but not warmed up yet: start loading now
            ctx.models.load(name)
        raise HTTPException(
            status_code=503,
            detail={"component": name, "status": exc.status, "message": str(exc)},
        ) from exc


@lru_cache(maxsize=2)
def _espeak_g2p(model_id: str) -> G2P:
    # Only the token list of the acoustic model is needed: no weights are loaded.
    return EspeakG2P(load_vocab(model_id).tokens)


def get_g2p(ctx: EngineContext) -> G2P:
    if ctx.g2p is not None:
        return ctx.g2p()
    return _espeak_g2p(ctx.scoring_cfg.acoustic.model_id)


class Unavailable(BaseModel):
    """Why a Claude feature cannot answer now, with the Italian text the UI shows."""

    reason: FailureReason
    message: str


def unavailable(reason: FailureReason) -> Unavailable:
    return Unavailable(reason=reason, message=UNAVAILABLE_MESSAGES[reason])


class ClaudeAccess:
    """A ready Claude client and the user's settings, or the reason there is none."""

    def __init__(self, ctx: EngineContext) -> None:
        self.settings: UserSettings = load_settings(ctx.db, ctx.app_cfg.user_defaults)
        spend = spend_status(ctx.db, ctx.app_cfg.llm, self.settings.monthly_spend_limit_usd)
        self.spend_warning = spend.warning
        key = ctx.keys.get()
        self.problem: Literal["no_api_key", "spend_limit"] | None = (
            "no_api_key" if not key else "spend_limit" if spend.blocked else None
        )
        self._client: StructuredLlm | None = ctx.llm(key) if key and not spend.blocked else None

    @property
    def client(self) -> StructuredLlm:
        if self._client is None:
            raise LlmError(self.problem or "no_api_key")
        return self._client
