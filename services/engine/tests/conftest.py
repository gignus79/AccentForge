from __future__ import annotations

from collections.abc import Callable, Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from engine.api.app import create_app
from engine.api.context import EngineContext
from engine.core.app_config import DATA_DIR_ENV, Component, default_app_config
from engine.core.config import default_scoring_config
from engine.core.jobs import HeavyJobQueue
from engine.core.models import ModelManager
from engine.core.secrets import MemoryKeyStore
from engine.db.database import Database
from engine.llm.client import LlmFactory, StructuredLlm


def _no_network_llm(_api_key: str) -> StructuredLlm:
    raise AssertionError("tests must never call the real Claude API: pass llm= to make_ctx")


TOKEN = "test-token"


def make_ctx(
    tmp_path: Path,
    loaders: dict[Component, Callable[[], object]] | None = None,
    downloaded: bool = False,
    api_key: str | None = None,
    llm: LlmFactory = _no_network_llm,
) -> EngineContext:
    app_cfg = default_app_config()
    app_cfg = app_cfg.model_copy(
        update={
            "models": app_cfg.models.model_copy(update={"prewarm": False}),
            # never touch the real ~/Library/Application Support/AccentForge from tests
            "paths": app_cfg.paths.model_copy(update={"data_dir": str(tmp_path / "data")}),
        }
    )
    jobs = HeavyJobQueue()
    db = Database(tmp_path / "test.db")
    db.migrate()
    return EngineContext(
        app_cfg=app_cfg,
        scoring_cfg=default_scoring_config(),
        token=TOKEN,
        models=ModelManager(loaders or {"scorer": lambda: "S"}, jobs, lambda _n: downloaded),
        jobs=jobs,
        db=db,
        keys=MemoryKeyStore(api_key),
        llm=llm,
    )


@pytest.fixture
def ctx(tmp_path: Path) -> EngineContext:
    return make_ctx(tmp_path)


@pytest.fixture
def client(ctx: EngineContext) -> Iterator[TestClient]:
    with TestClient(create_app(ctx), headers={ctx.app_cfg.server.token_header: TOKEN}) as c:
        yield c


@pytest.fixture(autouse=True)
def _isolated_data_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Guard: anything resolving the data dir via the environment lands in tmp too."""
    monkeypatch.setenv(DATA_DIR_ENV, str(tmp_path / "data"))
