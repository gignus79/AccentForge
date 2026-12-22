"""SQLite schema (PRD §6). The UI never touches the database: only the engine does.

Every change here needs a new Alembic revision in engine/db/migrations/versions.
"""

from __future__ import annotations

from datetime import UTC, datetime

from sqlmodel import Field, SQLModel


def utcnow() -> datetime:
    return datetime.now(UTC)


class Setting(SQLModel, table=True):
    __tablename__ = "settings"  # pyright: ignore[reportAssignmentType]

    key: str = Field(primary_key=True)
    value_json: str


class PracticeSession(SQLModel, table=True):
    __tablename__ = "sessions"  # pyright: ignore[reportAssignmentType]

    id: int | None = Field(default=None, primary_key=True)
    mode: str  # drill | conversation
    accent: str  # en-US | en-GB
    scenario_id: str | None = None
    custom_prompt: str | None = None
    started_at: datetime = Field(default_factory=utcnow)
    ended_at: datetime | None = None
    title: str | None = None  # shown in the history list (scenario title or the user's own)
    history_summary: str | None = None  # fast_model summary of the turns before the next field
    history_summary_upto: int | None = None  # turns with idx < this are covered by the summary
    summary_json: str | None = None  # end-of-session SessionSummary


class Attempt(SQLModel, table=True):
    __tablename__ = "attempts"  # pyright: ignore[reportAssignmentType]

    id: int | None = Field(default=None, primary_key=True)
    session_id: int = Field(foreign_key="sessions.id", index=True)
    created_at: datetime = Field(default_factory=utcnow)
    target_text: str | None = None  # null in conversation
    transcript: str | None = None
    audio_path: str | None = None  # null once the recording is deleted by retention
    overall_score: float
    wpm: float | None = None
    pause_count: int | None = None
    pause_ms_total: int | None = None
    filler_count: int | None = None
    scorer_version: str
    fluency_json: str | None = None  # full FluencyMetrics (the columns above are the indexed part)


class WordScoreRow(SQLModel, table=True):
    __tablename__ = "word_scores"  # pyright: ignore[reportAssignmentType]

    id: int | None = Field(default=None, primary_key=True)
    attempt_id: int = Field(foreign_key="attempts.id", index=True)
    idx: int
    word: str
    score: float
    start_ms: int | None = None
    end_ms: int | None = None


class PhonemeScoreRow(SQLModel, table=True):
    __tablename__ = "phoneme_scores"  # pyright: ignore[reportAssignmentType]

    id: int | None = Field(default=None, primary_key=True)
    word_score_id: int = Field(foreign_key="word_scores.id", index=True)
    idx: int
    expected: str | None = None  # null for insertions
    detected: str | None = None  # null for deletions
    score: float
    error_type: str  # none | substitution | deletion | insertion


class GrammarIssueRow(SQLModel, table=True):
    __tablename__ = "grammar_issues"  # pyright: ignore[reportAssignmentType]

    id: int | None = Field(default=None, primary_key=True)
    attempt_id: int = Field(foreign_key="attempts.id", index=True)
    category: str
    span: str
    correction: str
    explanation: str


class ConversationTurn(SQLModel, table=True):
    __tablename__ = "conversation_turns"  # pyright: ignore[reportAssignmentType]

    id: int | None = Field(default=None, primary_key=True)
    session_id: int = Field(foreign_key="sessions.id", index=True)
    idx: int
    role: str  # user | assistant
    text: str
    attempt_id: int | None = Field(default=None, foreign_key="attempts.id")


class DrillSentence(SQLModel, table=True):
    __tablename__ = "drill_sentences"  # pyright: ignore[reportAssignmentType]

    id: int | None = Field(default=None, primary_key=True)
    text: str
    accent: str | None = None  # null = both accents
    target_phonemes_json: str
    source: str  # curated | claude | user
    level: str | None = None  # A2 | B1 | B2 | C1


class LlmCall(SQLModel, table=True):
    __tablename__ = "llm_calls"  # pyright: ignore[reportAssignmentType]

    id: int | None = Field(default=None, primary_key=True)
    session_id: int | None = Field(default=None, foreign_key="sessions.id", index=True)
    purpose: str
    model: str
    input_tokens: int
    output_tokens: int
    cache_read_tokens: int = 0
    cache_write_tokens: int = 0
    latency_ms: int
    created_at: datetime = Field(default_factory=utcnow, index=True)


class AttemptFeedback(SQLModel, table=True):
    """Claude's coaching for a drill attempt, kept so it is paid for only once."""

    __tablename__ = "attempt_feedback"  # pyright: ignore[reportAssignmentType]

    attempt_id: int = Field(foreign_key="attempts.id", primary_key=True)
    model: str
    feedback_json: str
    created_at: datetime = Field(default_factory=utcnow)


class TurnAnalysisRow(SQLModel, table=True):
    """Claude's correction drawer for a conversation turn of the user."""

    __tablename__ = "turn_analyses"  # pyright: ignore[reportAssignmentType]

    turn_id: int = Field(foreign_key="conversation_turns.id", primary_key=True)
    model: str
    analysis_json: str
    created_at: datetime = Field(default_factory=utcnow)
