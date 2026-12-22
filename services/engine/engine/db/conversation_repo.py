"""Persistence of conversation sessions: turns, correction drawers, summaries (PRD §5.3, §6)."""

from __future__ import annotations

from dataclasses import dataclass

from sqlmodel import col, func, select

from engine.core.config import Accent
from engine.db.database import Database
from engine.db.models import (
    Attempt,
    ConversationTurn,
    GrammarIssueRow,
    PracticeSession,
    TurnAnalysisRow,
    utcnow,
)
from engine.llm.schemas import ConversationTurnAnalysis

CONVERSATION = "conversation"


def create_conversation(
    db: Database,
    *,
    accent: Accent,
    title: str,
    scenario_id: str | None,
    custom_prompt: str | None,
    opening_text: str,
) -> int:
    with db.session() as s:
        session = PracticeSession(
            mode=CONVERSATION,
            accent=accent,
            scenario_id=scenario_id,
            custom_prompt=custom_prompt,
            title=title,
        )
        s.add(session)
        s.flush()
        assert session.id is not None
        s.add(ConversationTurn(session_id=session.id, idx=0, role="assistant", text=opening_text))
        s.commit()
        return session.id


def get_conversation(db: Database, session_id: int) -> PracticeSession | None:
    with db.session() as s:
        session = s.get(PracticeSession, session_id)
        return session if session is not None and session.mode == CONVERSATION else None


def list_turns(db: Database, session_id: int) -> list[ConversationTurn]:
    with db.session() as s:
        return list(
            s.exec(
                select(ConversationTurn)
                .where(ConversationTurn.session_id == session_id)
                .order_by(col(ConversationTurn.idx))
            ).all()
        )


def add_turn(
    db: Database, session_id: int, role: str, text: str, attempt_id: int | None = None
) -> ConversationTurn:
    with db.session() as s:
        last = s.exec(
            select(func.max(ConversationTurn.idx)).where(ConversationTurn.session_id == session_id)
        ).one()
        turn = ConversationTurn(
            session_id=session_id,
            idx=0 if last is None else last + 1,
            role=role,
            text=text,
            attempt_id=attempt_id,
        )
        s.add(turn)
        s.commit()
        return turn


def set_turn_attempt(db: Database, turn_id: int, attempt_id: int) -> None:
    with db.session() as s:
        turn = s.get(ConversationTurn, turn_id)
        if turn is None:
            return
        turn.attempt_id = attempt_id
        s.add(turn)
        s.commit()


def save_turn_analysis(
    db: Database,
    turn_id: int,
    attempt_id: int | None,
    model: str,
    analysis: ConversationTurnAnalysis,
) -> None:
    """Keep the drawer of a turn; its grammar issues also feed the dashboard (spoken turns only:
    `grammar_issues` belongs to an attempt)."""
    with db.session() as s:
        s.merge(
            TurnAnalysisRow(turn_id=turn_id, model=model, analysis_json=analysis.model_dump_json())
        )
        if attempt_id is not None:
            for issue in analysis.issues:
                s.add(
                    GrammarIssueRow(
                        attempt_id=attempt_id,
                        category=issue.category,
                        span=issue.span,
                        correction=issue.correction,
                        explanation=issue.explanation_it,
                    )
                )
        s.commit()


def load_turn_analyses(db: Database, session_id: int) -> dict[int, ConversationTurnAnalysis]:
    """Analyses of a session by turn id."""
    with db.session() as s:
        rows = s.exec(
            select(TurnAnalysisRow)
            .join(ConversationTurn, col(TurnAnalysisRow.turn_id) == col(ConversationTurn.id))
            .where(ConversationTurn.session_id == session_id)
        ).all()
    return {r.turn_id: ConversationTurnAnalysis.model_validate_json(r.analysis_json) for r in rows}


def session_attempts(db: Database, session_id: int) -> list[Attempt]:
    with db.session() as s:
        return list(
            s.exec(
                select(Attempt).where(Attempt.session_id == session_id).order_by(col(Attempt.id))
            ).all()
        )


def set_history_summary(db: Database, session_id: int, summary: str, upto_idx: int) -> None:
    with db.session() as s:
        session = s.get(PracticeSession, session_id)
        if session is None:
            return
        session.history_summary = summary
        session.history_summary_upto = upto_idx
        s.add(session)
        s.commit()


def end_conversation(db: Database, session_id: int, summary_json: str) -> None:
    with db.session() as s:
        session = s.get(PracticeSession, session_id)
        if session is None:
            return
        session.ended_at = session.ended_at or utcnow()
        session.summary_json = summary_json
        s.add(session)
        s.commit()


@dataclass(frozen=True)
class ConversationOverview:
    session: PracticeSession
    user_turns: int
    mean_score: float | None


def list_conversations(db: Database, limit: int) -> list[ConversationOverview]:
    with db.session() as s:
        sessions = s.exec(
            select(PracticeSession)
            .where(PracticeSession.mode == CONVERSATION)
            .order_by(col(PracticeSession.id).desc())
            .limit(limit)
        ).all()
        out: list[ConversationOverview] = []
        for session in sessions:
            turns = s.exec(
                select(func.count(col(ConversationTurn.id))).where(
                    ConversationTurn.session_id == session.id, ConversationTurn.role == "user"
                )
            ).one()
            mean = s.exec(
                select(func.avg(Attempt.overall_score)).where(Attempt.session_id == session.id)
            ).one()
            out.append(
                ConversationOverview(
                    session=session,
                    user_turns=turns,
                    mean_score=None if mean is None else round(float(mean), 1),
                )
            )
        return out
