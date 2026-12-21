"""Print the engine's OpenAPI schema (the source of the UI's TypeScript types, PRD §0).

Builds the app on a throwaway database and loads no model: only the routes matter.
"""

from __future__ import annotations

import json
import sys
import tempfile
from pathlib import Path

from engine.api.app import create_app
from engine.api.context import EngineContext
from engine.core.app_config import default_app_config
from engine.core.config import default_scoring_config
from engine.core.jobs import HeavyJobQueue
from engine.core.models import ModelManager
from engine.core.secrets import MemoryKeyStore
from engine.db.database import Database
from engine.llm.client import anthropic_factory


def openapi_schema() -> dict[str, object]:
    app_cfg = default_app_config()
    with tempfile.TemporaryDirectory() as tmp:
        jobs = HeavyJobQueue()
        db = Database(Path(tmp) / "schema.db")
        ctx = EngineContext(
            app_cfg=app_cfg,
            scoring_cfg=default_scoring_config(),
            token="",
            models=ModelManager({}, jobs, lambda _name: False),
            jobs=jobs,
            db=db,
            keys=MemoryKeyStore(None),
            llm=anthropic_factory(app_cfg.llm),
        )
        try:
            return create_app(ctx).openapi()
        finally:
            db.dispose()
            jobs.shutdown()


def main() -> None:
    json.dump(openapi_schema(), sys.stdout, indent=2, ensure_ascii=False)
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
