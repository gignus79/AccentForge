"""Small helpers shared by the routers."""

from __future__ import annotations

from fastapi import HTTPException

from engine.api.context import EngineContext
from engine.core.app_config import Component
from engine.core.models import ComponentNotReadyError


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
