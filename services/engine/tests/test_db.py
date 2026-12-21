from __future__ import annotations

from pathlib import Path

import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import inspect
from sqlalchemy.exc import IntegrityError
from sqlmodel import SQLModel

from engine.db.database import Database
from engine.db.models import Attempt, PracticeSession


def test_migrations_create_every_table_and_match_the_models(tmp_path: Path) -> None:
    db = Database(tmp_path / "x.db")
    db.migrate()
    tables = set(inspect(db.engine).get_table_names())
    assert set(SQLModel.metadata.tables) <= tables
    with db.engine.connect() as conn:
        diff = compare_metadata(MigrationContext.configure(conn), SQLModel.metadata)
    assert diff == [], f"models changed without a migration: {diff}"


def test_migrate_is_idempotent(tmp_path: Path) -> None:
    db = Database(tmp_path / "x.db")
    db.migrate()
    db.migrate()


def test_foreign_keys_are_enforced(tmp_path: Path) -> None:
    db = Database(tmp_path / "x.db")
    db.migrate()
    with db.session() as s:
        s.add(Attempt(session_id=999, overall_score=80.0, scorer_version="v"))
        with pytest.raises(IntegrityError):
            s.commit()
    with db.session() as s:
        sess = PracticeSession(mode="drill", accent="en-US")
        s.add(sess)
        s.commit()
        s.add(Attempt(session_id=sess.id or 0, overall_score=80.0, scorer_version="v"))
        s.commit()
