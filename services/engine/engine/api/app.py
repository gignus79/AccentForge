"""FastAPI application: token-protected local API for the Tauri UI (PRD §2.2, §7)."""

from __future__ import annotations

import asyncio
import logging
import secrets
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from importlib.metadata import version
from typing import Literal

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from engine.api.context import EngineContext
from engine.api.routes_analytics import analytics_router
from engine.api.routes_conversation import conversation_router
from engine.api.routes_drill import drill_router
from engine.api.routes_history import history_router
from engine.api.routes_models import models_router
from engine.api.routes_sentences import sentences_router
from engine.api.routes_settings import settings_router
from engine.api.routes_tts import tts_router
from engine.core.models import ComponentStatus
from engine.core.retention import purge_recordings
from engine.db.settings_repo import load_settings
from engine.phonetics.version import scorer_version

log = logging.getLogger(__name__)


class HealthResponse(BaseModel):
    status: Literal["ok"]
    engine_version: str
    scorer_version: str
    components: list[ComponentStatus]


class ErrorResponse(BaseModel):
    detail: str


def create_app(ctx: EngineContext) -> FastAPI:
    app_cfg, token, models = ctx.app_cfg, ctx.token, ctx.models

    def apply_retention() -> None:
        try:
            days = load_settings(ctx.db, app_cfg.user_defaults).recording_retention_days
            purge_recordings(ctx.db, app_cfg.data_path(app_cfg.storage.recordings_dir), days)
        except Exception:  # housekeeping must never stop the engine from starting
            log.exception("retention cleanup failed")

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        if app_cfg.models.prewarm:
            models.prewarm(app_cfg.models.prewarm_order)
        cleanup = asyncio.create_task(asyncio.to_thread(apply_retention))
        yield
        await cleanup
        ctx.jobs.shutdown()
        ctx.db.dispose()

    app = FastAPI(
        title="AccentForge engine", version=version("accentforge-engine"), lifespan=lifespan
    )
    header = app_cfg.server.token_header

    @app.middleware("http")
    async def require_token(  # pyright: ignore[reportUnusedFunction]
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        if request.method != "OPTIONS":
            sent = request.headers.get(header, "")
            if not secrets.compare_digest(sent.encode(), token.encode()):
                return JSONResponse({"detail": "invalid or missing token"}, status_code=401)
        return await call_next(request)

    # Added last = outermost: preflight requests and 401 responses still get CORS headers.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=app_cfg.server.cors_origins,
        allow_methods=["*"],
        allow_headers=[header, "Content-Type"],
    )

    @app.get("/health", response_model=HealthResponse, responses={401: {"model": ErrorResponse}})
    def health() -> HealthResponse:  # pyright: ignore[reportUnusedFunction]
        return HealthResponse(
            status="ok",
            engine_version=app.version,
            scorer_version=scorer_version(ctx.scoring_cfg),
            components=models.statuses(),
        )

    app.include_router(settings_router(ctx))
    app.include_router(tts_router(ctx))
    app.include_router(drill_router(ctx))
    app.include_router(sentences_router(ctx))
    app.include_router(history_router(ctx))
    app.include_router(models_router(ctx))
    app.include_router(analytics_router(ctx))
    app.include_router(conversation_router(ctx))
    return app
