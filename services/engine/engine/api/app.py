"""FastAPI application: token-protected local API for the Tauri UI (PRD §2.2, §7)."""

from __future__ import annotations

import secrets
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from importlib.metadata import version
from typing import Literal

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from engine.core.app_config import AppConfig
from engine.core.config import ScoringConfig
from engine.core.jobs import HeavyJobQueue
from engine.core.models import ComponentStatus, ModelManager
from engine.phonetics.version import scorer_version


class HealthResponse(BaseModel):
    status: Literal["ok"]
    engine_version: str
    scorer_version: str
    components: list[ComponentStatus]


class ErrorResponse(BaseModel):
    detail: str


def create_app(
    app_cfg: AppConfig,
    scoring_cfg: ScoringConfig,
    token: str,
    models: ModelManager,
    jobs: HeavyJobQueue,
) -> FastAPI:
    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        if app_cfg.models.prewarm:
            models.prewarm(app_cfg.models.prewarm_order)
        yield
        jobs.shutdown()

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
            scorer_version=scorer_version(scoring_cfg),
            components=models.statuses(),
        )

    return app
