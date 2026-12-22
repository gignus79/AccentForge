"""Persistence of practice sessions and drill attempts with their word/phoneme scores."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import cast

from sqlmodel import col, func, select

from engine.core.config import Accent, ScoringConfig
from engine.db.database import Database
from engine.db.models import (
    Attempt,
    AttemptFeedback,
    PhonemeScoreRow,
    PracticeSession,
    WordScoreRow,
)
from engine.fluency.metrics import FluencyMetrics
from engine.phonetics.results import ErrorType, PhonemeScore, SentenceScore, WordScore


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


def _apply_fluency(attempt: Attempt, fluency: FluencyMetrics | None) -> None:
    if fluency is None:
        return
    attempt.wpm = fluency.wpm
    attempt.pause_count = fluency.pause_count
    attempt.pause_ms_total = fluency.pause_ms_total
    attempt.filler_count = fluency.filler_count
    attempt.fluency_json = fluency.model_dump_json()


def save_attempt(
    db: Database,
    session_id: int,
    target_text: str | None,
    audio_path: str | None,
    res: SentenceScore,
    *,
    transcript: str | None = None,
    fluency: FluencyMetrics | None = None,
) -> int:
    """Store an attempt with its word and phoneme scores. ``target_text`` is None in conversation,
    where the transcript is what was scored."""
    with db.session() as s:
        attempt = Attempt(
            session_id=session_id,
            target_text=target_text,
            transcript=transcript,
            audio_path=audio_path,
            overall_score=res.overall_score,
            scorer_version=res.scorer_version,
        )
        _apply_fluency(attempt, fluency)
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


def save_fluency(db: Database, attempt_id: int, transcript: str, fluency: FluencyMetrics) -> None:
    with db.session() as s:
        attempt = s.get(Attempt, attempt_id)
        if attempt is None:
            return
        attempt.transcript = transcript
        _apply_fluency(attempt, fluency)
        s.add(attempt)
        s.commit()


def stored_fluency(attempt: Attempt) -> FluencyMetrics | None:
    return (
        FluencyMetrics.model_validate_json(attempt.fluency_json) if attempt.fluency_json else None
    )


def previous_attempt(
    db: Database, session_id: int, target_text: str, before_id: int
) -> StoredAttempt | None:
    """The previous attempt at the same sentence in the same session, with its word scores."""
    with db.session() as s:
        row = s.exec(
            select(Attempt.id)
            .where(
                Attempt.session_id == session_id,
                Attempt.target_text == target_text,
                col(Attempt.id) < before_id,
            )
            .order_by(col(Attempt.id).desc())
        ).first()
    return load_attempt(db, row) if row is not None else None


def best_score(db: Database, target_text: str, version: str, before_id: int) -> float | None:
    """Best earlier score on this sentence, among attempts scored by the same scorer version."""
    with db.session() as s:
        return s.exec(
            select(func.max(Attempt.overall_score)).where(
                Attempt.target_text == target_text,
                Attempt.scorer_version == version,
                col(Attempt.id) < before_id,
            )
        ).one()


def green_streak(
    db: Database, target_text: str, version: str, green: float, yellow: float, upto_id: int
) -> int:
    """How many attempts in a row on this text, ending with ``upto_id``, were clean.

    Clean = green overall and no red word: a long sentence can average green with one word
    still wrong, and that is not a sentence the learner has mastered.
    """
    with db.session() as s:
        rows = s.exec(
            select(Attempt.overall_score, func.min(WordScoreRow.score))
            .join(WordScoreRow, col(WordScoreRow.attempt_id) == col(Attempt.id), isouter=True)
            .where(
                Attempt.target_text == target_text,
                Attempt.scorer_version == version,
                col(Attempt.id) <= upto_id,
            )
            .group_by(col(Attempt.id))
            .order_by(col(Attempt.id).desc())
        ).all()
    streak = 0
    for overall, worst_word in rows:
        if overall < green or (worst_word is not None and worst_word < yellow):
            break
        streak += 1
    return streak


def rebuild_words(stored: StoredAttempt, cfg: ScoringConfig) -> list[WordScore]:
    """The scorer's word results as they were stored (phoneme timing and llr are not kept)."""
    return [
        WordScore(
            idx=w.row.idx,
            word=w.row.word,
            score=w.row.score,
            color=cfg.color(w.row.score),
            start_ms=w.row.start_ms,
            end_ms=w.row.end_ms,
            phonemes=[
                PhonemeScore(
                    idx=p.idx,
                    expected=p.expected,
                    detected=p.detected,
                    score=p.score,
                    llr=None,
                    error_type=cast(ErrorType, p.error_type),
                    start_ms=None,
                    end_ms=None,
                )
                for p in w.phonemes
            ],
        )
        for w in stored.words
    ]


@dataclass(frozen=True)
class AttemptSummary:
    attempt: Attempt
    mode: str
    accent: str
    title: str | None


def list_attempts(
    db: Database, limit: int, offset: int, mode: str | None = None, since: datetime | None = None
) -> tuple[list[AttemptSummary], int]:
    """Newest first, with the total number of matching attempts."""
    with db.session() as s:
        base = select(Attempt, PracticeSession).join(
            PracticeSession, col(Attempt.session_id) == col(PracticeSession.id)
        )
        count = select(func.count(col(Attempt.id))).join(
            PracticeSession, col(Attempt.session_id) == col(PracticeSession.id)
        )
        if mode is not None:
            base = base.where(PracticeSession.mode == mode)
            count = count.where(PracticeSession.mode == mode)
        if since is not None:
            base = base.where(col(Attempt.created_at) >= since)
            count = count.where(col(Attempt.created_at) >= since)
        rows = s.exec(base.order_by(col(Attempt.id).desc()).limit(limit).offset(offset)).all()
        total = s.exec(count).one()
    return (
        [AttemptSummary(attempt=a, mode=p.mode, accent=p.accent, title=p.title) for a, p in rows],
        total,
    )
