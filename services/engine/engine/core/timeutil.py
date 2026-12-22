"""Instants read back from SQLite are naive UTC: these helpers make that explicit."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Annotated

from pydantic import AfterValidator


def as_utc(moment: datetime) -> datetime:
    """The same instant, timezone-aware (a naive value is a UTC instant from the database)."""
    return moment.replace(tzinfo=UTC) if moment.tzinfo is None else moment.astimezone(UTC)


def local_day(moment: datetime) -> str:
    """Calendar day of an instant in the user's timezone, as YYYY-MM-DD."""
    return as_utc(moment).astimezone().date().isoformat()


# API models use this type, so clients always receive an offset and never guess the timezone.
UtcDatetime = Annotated[datetime, AfterValidator(as_utc)]
