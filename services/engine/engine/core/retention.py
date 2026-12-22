"""Deletion of old recordings (PRD §6): the audio goes, the scores stay."""

from __future__ import annotations

import logging
from datetime import datetime, timedelta
from pathlib import Path

from sqlmodel import col, select

from engine.db.database import Database
from engine.db.models import Attempt, utcnow

log = logging.getLogger(__name__)


def purge_recordings(
    db: Database, recordings_dir: Path, retention_days: int | None, now: datetime | None = None
) -> int:
    """Delete the recordings older than ``retention_days`` (all of them when None).

    Returns how many attempts lost their audio. Files are removed first; a file that is already
    gone is not an error.
    """
    q = select(Attempt).where(col(Attempt.audio_path).is_not(None))
    if retention_days is not None:
        q = q.where(col(Attempt.created_at) < (now or utcnow()) - timedelta(days=retention_days))
    root = recordings_dir.resolve()
    removed = 0
    with db.session() as s:
        for attempt in s.exec(q).all():
            assert attempt.audio_path is not None
            path = (recordings_dir / attempt.audio_path).resolve()
            if root in path.parents:  # never follow a stored path out of the recordings folder
                path.unlink(missing_ok=True)
                parent = path.parent
                if parent != root and parent.is_dir() and not any(parent.iterdir()):
                    parent.rmdir()
            attempt.audio_path = None
            s.add(attempt)
            removed += 1
        s.commit()
    if removed:
        log.info("retention: removed %d recordings", removed)
    return removed
