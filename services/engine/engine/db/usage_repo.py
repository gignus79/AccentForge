"""Claude usage accounting and the monthly spending limit (PRD §4.5)."""

from __future__ import annotations

from datetime import UTC, datetime

from pydantic import BaseModel
from sqlmodel import col, select

from engine.core.app_config import LlmConfig
from engine.db.database import Database
from engine.db.models import LlmCall
from engine.llm.client import TokenUsage
from engine.llm.pricing import cost_usd


class SpendStatus(BaseModel):
    month_usd: float
    limit_usd: float  # 0 = no limit
    warning: bool  # at or above the warning fraction of the limit
    blocked: bool  # at or above the limit: no more Claude calls this month


def record_llm_call(
    db: Database,
    *,
    session_id: int | None,
    purpose: str,
    model: str,
    usage: TokenUsage,
    latency_ms: int,
) -> None:
    with db.session() as s:
        s.add(
            LlmCall(
                session_id=session_id,
                purpose=purpose,
                model=model,
                input_tokens=usage.input_tokens,
                output_tokens=usage.output_tokens,
                cache_read_tokens=usage.cache_read_tokens,
                cache_write_tokens=usage.cache_write_tokens,
                latency_ms=latency_ms,
            )
        )
        s.commit()


def month_start(now: datetime | None = None) -> datetime:
    """Start of the current calendar month in local time, as a UTC instant."""
    local = (now or datetime.now(UTC)).astimezone()
    return local.replace(day=1, hour=0, minute=0, second=0, microsecond=0).astimezone(UTC)


def spend_since(db: Database, since: datetime, cfg: LlmConfig) -> float:
    with db.session() as s:
        rows = s.exec(select(LlmCall).where(col(LlmCall.created_at) >= since)).all()
    return sum(
        cost_usd(
            cfg.price(r.model),
            r.input_tokens,
            r.output_tokens,
            r.cache_read_tokens,
            r.cache_write_tokens,
        )
        for r in rows
    )


def session_cost(db: Database, session_id: int, cfg: LlmConfig) -> float:
    """Estimated Claude cost of one practice session, in USD."""
    with db.session() as s:
        rows = s.exec(select(LlmCall).where(LlmCall.session_id == session_id)).all()
    return round(
        sum(
            cost_usd(
                cfg.price(r.model),
                r.input_tokens,
                r.output_tokens,
                r.cache_read_tokens,
                r.cache_write_tokens,
            )
            for r in rows
        ),
        4,
    )


def spend_status(db: Database, cfg: LlmConfig, limit_usd: float) -> SpendStatus:
    spent = spend_since(db, month_start(), cfg)
    limited = limit_usd > 0
    return SpendStatus(
        month_usd=round(spent, 4),
        limit_usd=limit_usd,
        warning=limited and spent >= cfg.spend_warning_fraction * limit_usd,
        blocked=limited and spent >= limit_usd,
    )
