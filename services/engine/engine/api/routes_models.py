"""/models: state of the ML components and their first-run download (PRD §3.8)."""

from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel

from engine.api.context import EngineContext
from engine.core.app_config import Component
from engine.core.components import repo_ids
from engine.core.downloads import DownloadManager, DownloadProgress
from engine.core.models import Status


class ModelStatus(BaseModel):
    name: Component
    repo_id: str
    status: Status
    error: str | None
    load_seconds: float | None
    download: DownloadProgress


class ModelsStatusResponse(BaseModel):
    models: list[ModelStatus]
    all_ready: bool
    missing: list[Component]  # components that still have to be downloaded


class DownloadRequest(BaseModel):
    components: list[Component] | None = None  # default: every missing component


def models_router(ctx: EngineContext) -> APIRouter:
    r = APIRouter(tags=["models"])
    downloads = ctx.downloads or DownloadManager(
        repo_ids(ctx.scoring_cfg),
        {name: spec.patterns for name, spec in ctx.app_cfg.models.download.items()},
        on_done=ctx.models.load,
    )

    def status() -> ModelsStatusResponse:
        models = [
            ModelStatus(
                name=c.name,
                repo_id=downloads.repo_id(c.name),
                status=c.status,
                error=c.error,
                load_seconds=c.load_seconds,
                download=downloads.progress(c.name),
            )
            for c in ctx.models.statuses()
        ]
        return ModelsStatusResponse(
            models=models,
            all_ready=all(m.status == "ready" for m in models),
            missing=[m.name for m in models if m.status == "not_downloaded"],
        )

    @r.get("/models/status", response_model=ModelsStatusResponse)
    def models_status() -> ModelsStatusResponse:  # pyright: ignore[reportUnusedFunction]
        return status()

    @r.post("/models/download", response_model=ModelsStatusResponse, status_code=202)
    def models_download(req: DownloadRequest) -> ModelsStatusResponse:  # pyright: ignore[reportUnusedFunction]
        """Start downloading the missing models in the background; poll /models/status.

        A model is loaded as soon as its download ends.
        """
        current: dict[Component, Status] = {c.name: c.status for c in ctx.models.statuses()}
        for name in req.components or list(current):
            if current.get(name) == "not_downloaded":
                downloads.start(name)
            elif current.get(name) in ("not_loaded", "error"):
                ctx.models.load(name)
        return status()

    return r
