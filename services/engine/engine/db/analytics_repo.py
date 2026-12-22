"""Queries behind the dashboard (PRD §5.4): raw rows only, aggregation is in engine.core.analytics."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from sqlmodel import col, func, select

from engine.core.analytics import Observation
from engine.db.database import Database
from engine.db.models import (
    Attempt,
    GrammarIssueRow,
    PhonemeScoreRow,
    PracticeSession,
    WordScoreRow,
)


def phoneme_observations(
    db: Database,
    *,
    version: str,
    since: datetime | None = None,
    session_id: int | None = None,
) -> list[Observation]:
    """Every scored phoneme of the attempts made with scorer ``version``."""
    q = (
        select(Attempt, WordScoreRow, PhonemeScoreRow)
        .join(WordScoreRow, col(PhonemeScoreRow.word_score_id) == col(WordScoreRow.id))
        .join(Attempt, col(WordScoreRow.attempt_id) == col(Attempt.id))
        .where(Attempt.scorer_version == version)
    )
    if since is not None:
        q = q.where(col(Attempt.created_at) >= since)
    if session_id is not None:
        q = q.where(Attempt.session_id == session_id)
    with db.session() as s:
        rows = s.exec(q).all()
    return [
        Observation(
            attempt_id=a.id or 0,
            created_at=a.created_at,
            word=w.word,
            expected=p.expected,
            detected=p.detected,
            score=p.score,
            error_type=p.error_type,
        )
        for a, w, p in rows
    ]


@dataclass(frozen=True)
class AttemptRow:
    attempt: Attempt
    mode: str


def attempts_since(db: Database, since: datetime | None) -> list[AttemptRow]:
    q = select(Attempt, col(PracticeSession.mode)).join(
        PracticeSession, col(Attempt.session_id) == col(PracticeSession.id)
    )
    if since is not None:
        q = q.where(col(Attempt.created_at) >= since)
    with db.session() as s:
        return [AttemptRow(attempt=a, mode=m) for a, m in s.exec(q.order_by(col(Attempt.id))).all()]


def grammar_issues_since(db: Database, since: datetime | None) -> list[GrammarIssueRow]:
    q = select(GrammarIssueRow).join(Attempt, col(GrammarIssueRow.attempt_id) == col(Attempt.id))
    if since is not None:
        q = q.where(col(Attempt.created_at) >= since)
    with db.session() as s:
        return list(s.exec(q.order_by(col(GrammarIssueRow.id).desc())).all())


def attempts_per_text(db: Database) -> dict[str, int]:
    """How many times each drill sentence was attempted (to rotate practice material)."""
    with db.session() as s:
        rows = s.exec(
            select(col(Attempt.target_text), func.count(col(Attempt.id)))
            .where(col(Attempt.target_text).is_not(None))
            .group_by(col(Attempt.target_text))
        ).all()
    return {text: n for text, n in rows if text is not None}
