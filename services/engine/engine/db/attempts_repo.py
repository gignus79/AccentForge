"""Persistence of practice sessions and drill attempts with their word/phoneme scores."""

from __future__ import annotations

from dataclasses import dataclass
from typing import cast

from sqlmodel import col, select

from engine.core.config import Accent
from engine.db.database import Database
from engine.db.models import (
    Attempt,
    AttemptFeedback,
    PhonemeScoreRow,
    PracticeSession,
    WordScoreRow,
)
from engine.phonetics.results import SentenceScore


class SessionNotFoundError(LookupError):
    pass


def ensure_drill_session(db: Database, session_id: int | None, accent: Accent) -> int:
    """The given drill session, or a new one when none is given."""
    with db.session() as s:
        if session_id is not None:
            existing = s.get(PracticeSession, session_id)
            if existing is None or existing.mode != "drill":
                raise SessionNotFoundError(session_id)
            return session_id
        new = PracticeSession(mode="drill", accent=accent)
        s.add(new)
        s.commit()
        assert new.id is not None
        return new.id


def save_attempt(
    db: Database, session_id: int, target_text: str, audio_path: str | None, res: SentenceScore
) -> int:
    with db.session() as s:
        attempt = Attempt(
            session_id=session_id,
            target_text=target_text,
            audio_path=audio_path,
            overall_score=res.overall_score,
            scorer_version=res.scorer_version,
        )
        s.add(attempt)
        s.flush()
        assert attempt.id is not None
        for w in res.words:
            row = WordScoreRow(
                attempt_id=attempt.id,
                idx=w.idx,
                word=w.word,
                score=w.score,
                start_ms=w.start_ms,
                end_ms=w.end_ms,
            )
            s.add(row)
            s.flush()
            assert row.id is not None
            for p in w.phonemes:
                s.add(
                    PhonemeScoreRow(
                        word_score_id=row.id,
                        idx=p.idx,
                        expected=p.expected,
                        detected=p.detected,
                        score=p.score,
                        error_type=p.error_type,
                    )
                )
        s.commit()
        return attempt.id


def previous_score(db: Database, session_id: int, target_text: str, before_id: int) -> float | None:
    """Overall score of the previous attempt at the same sentence in the same session."""
    with db.session() as s:
        row = s.exec(
            select(Attempt)
            .where(
                Attempt.session_id == session_id,
                Attempt.target_text == target_text,
                col(Attempt.id) < before_id,
            )
            .order_by(col(Attempt.id).desc())
        ).first()
        return row.overall_score if row else None


@dataclass(frozen=True)
class StoredWord:
    row: WordScoreRow
    phonemes: list[PhonemeScoreRow]


@dataclass(frozen=True)
class StoredAttempt:
    attempt: Attempt
    accent: Accent
    words: list[StoredWord]


def load_attempt(db: Database, attempt_id: int) -> StoredAttempt | None:
    with db.session() as s:
        attempt = s.get(Attempt, attempt_id)
        if attempt is None:
            return None
        session = s.get(PracticeSession, attempt.session_id)
        assert session is not None
        words = s.exec(
            select(WordScoreRow)
            .where(WordScoreRow.attempt_id == attempt_id)
            .order_by(col(WordScoreRow.idx))
        ).all()
        stored = [
            StoredWord(
                row=w,
                phonemes=list(
                    s.exec(
                        select(PhonemeScoreRow)
                        .where(PhonemeScoreRow.word_score_id == w.id)
                        .order_by(col(PhonemeScoreRow.idx))
                    ).all()
                ),
            )
            for w in words
        ]
        return StoredAttempt(attempt=attempt, accent=cast(Accent, session.accent), words=stored)


def load_feedback(db: Database, attempt_id: int) -> AttemptFeedback | None:
    with db.session() as s:
        return s.get(AttemptFeedback, attempt_id)


def save_feedback(db: Database, attempt_id: int, model: str, feedback_json: str) -> None:
    with db.session() as s:
        s.merge(AttemptFeedback(attempt_id=attempt_id, model=model, feedback_json=feedback_json))
        s.commit()
