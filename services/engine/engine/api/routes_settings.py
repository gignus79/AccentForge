"""/settings and /settings/api-key (PRD §5.1, §7). The API key is write-only."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, SecretStr

from engine.api.context import EngineContext
from engine.core.user_settings import InvalidSettingError, UserSettings, UserSettingsUpdate
from engine.db.settings_repo import load_settings, update_settings
from engine.db.usage_repo import SpendStatus, spend_status
from engine.llm.client import FailureReason, LlmError
from engine.llm.coaching import UNAVAILABLE_MESSAGES

_KEY_PREFIX = "sk-ant-"


class SettingsResponse(BaseModel):
    settings: UserSettings
    has_api_key: bool


class ApiKeyStatus(BaseModel):
    has_api_key: bool


class ApiKeyTestResult(BaseModel):
    ok: bool
    reason: FailureReason | None
    message: str | None  # Italian text for the UI when the test fails


class ApiKeyIn(BaseModel):
    api_key: SecretStr


def settings_router(ctx: EngineContext) -> APIRouter:
    r = APIRouter(tags=["settings"])
    d, limits = ctx.app_cfg.user_defaults, ctx.app_cfg.user_limits

    def has_key() -> bool:
        return bool(ctx.keys.get())

    @r.get("/settings", response_model=SettingsResponse)
    def get_settings() -> SettingsResponse:  # pyright: ignore[reportUnusedFunction]
        return SettingsResponse(settings=load_settings(ctx.db, d), has_api_key=has_key())

    @r.put("/settings", response_model=SettingsResponse)
    def put_settings(update: UserSettingsUpdate) -> SettingsResponse:  # pyright: ignore[reportUnusedFunction]
        try:
            saved = update_settings(ctx.db, update, d, limits)
        except InvalidSettingError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        return SettingsResponse(settings=saved, has_api_key=has_key())

    @r.put("/settings/api-key", response_model=ApiKeyStatus)
    def put_api_key(body: ApiKeyIn) -> ApiKeyStatus:  # pyright: ignore[reportUnusedFunction]
        key = body.api_key.get_secret_value().strip()
        if not key.startswith(_KEY_PREFIX) or any(c.isspace() for c in key):
            raise HTTPException(status_code=422, detail="not an Anthropic API key")
        ctx.keys.set(key)
        return ApiKeyStatus(has_api_key=True)

    @r.delete("/settings/api-key", response_model=ApiKeyStatus)
    def delete_api_key() -> ApiKeyStatus:  # pyright: ignore[reportUnusedFunction]
        ctx.keys.delete()
        return ApiKeyStatus(has_api_key=False)

    @r.post("/settings/api-key/test", response_model=ApiKeyTestResult)
    def test_api_key() -> ApiKeyTestResult:  # pyright: ignore[reportUnusedFunction]
        """Checks the stored key with a free call (model list); never spends tokens."""
        key = ctx.keys.get()
        try:
            if not key:
                raise LlmError("no_api_key")
            ctx.llm(key).check_key()
        except LlmError as exc:
            return ApiKeyTestResult(
                ok=False, reason=exc.reason, message=UNAVAILABLE_MESSAGES[exc.reason]
            )
        return ApiKeyTestResult(ok=True, reason=None, message=None)

    @r.get("/usage", response_model=SpendStatus, tags=["usage"])
    def get_usage() -> SpendStatus:  # pyright: ignore[reportUnusedFunction]
        limit = load_settings(ctx.db, d).monthly_spend_limit_usd
        return spend_status(ctx.db, ctx.app_cfg.llm, limit)

    return r
