"""Alembic environment: migrations run programmatically from engine.db.database.Database."""

from __future__ import annotations

from alembic import context
from sqlalchemy import create_engine
from sqlmodel import SQLModel

import engine.db.models  # noqa: F401  (registers the tables on SQLModel.metadata)

config = context.config
target_metadata = SQLModel.metadata


def run_migrations_offline() -> None:
    context.configure(
        url=config.get_main_option("sqlalchemy.url"),
        target_metadata=target_metadata,
        literal_binds=True,
        render_as_batch=True,
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    conn = config.attributes.get("connection")
    if conn is None:
        url = config.get_main_option("sqlalchemy.url")
        assert url is not None
        with create_engine(url).connect() as fresh:
            _run(fresh)
    else:
        _run(conn)


def _run(conn: object) -> None:
    # render_as_batch: SQLite cannot ALTER most things; batch mode recreates tables instead
    context.configure(connection=conn, target_metadata=target_metadata, render_as_batch=True)  # pyright: ignore[reportArgumentType]
    with context.begin_transaction():
        context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
