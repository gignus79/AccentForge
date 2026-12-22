"""History of attempts and the articulation guide (PRD §5.4): read-only views of stored data."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import FileResponse
from pydantic import BaseModel

from engine.api.context import EngineContext
from engine.core.config import Accent
from engine.core.retention import purge_recordings
from engine.core.timeutil import UtcDatetime
from engine.db.attempts_repo import list_attempts, load_attempt, rebuild_words, stored_fluency
from engine.db.models import PracticeSession
from engine.fluency.metrics import FluencyMetrics
from engine.phonetics.results import Color, WordScore
from engine.phonetics.tips import (
    FocusItem,
    InsertionTip,
    PhonemeTip,
    build_focus,
    default_tips,
)
from engine.phonetics.version import scorer_version

Mode = Literal["drill", "conversation"]


class AttemptListItem(BaseModel):
    attempt_id: int
    session_id: int
    mode: Mode
    accent: Accent
    created_at: UtcDatetime
    text: str  # the target sentence in the drill, the transcript in conversation
    session_title: str | None
    overall_score: float
    color: Color
    comparable: bool  # scored by the current scorer version
    has_audio: bool


class AttemptListResponse(BaseModel):
    items: list[AttemptListItem]
    total: int
    limit: int
    offset: int


class AttemptDetail(AttemptListItem):
    target_text: str | None
    transcript: str | None
    scorer_version: str
    words: list[WordScore]  # as stored: no phoneme timing
    focus: list[FocusItem]
    fluency: FluencyMetrics | None


class GuideResponse(BaseModel):
    tips: list[PhonemeTip]
    insertions: list[InsertionTip]


class PurgeResult(BaseModel):
    removed: int


def history_router(ctx: EngineContext) -> APIRouter:
    r = APIRouter(tags=["history"])
    page = ctx.app_cfg.analytics.history_page_size
    recordings = ctx.app_cfg.data_path(ctx.app_cfg.storage.recordings_dir)
    current = scorer_version(ctx.scoring_cfg)

    def item(a_id: int, session: PracticeSession | None = None) -> AttemptDetail:
        stored = load_attempt(ctx.db, a_id)
        if stored is None:
            raise HTTPException(404, f"attempt {a_id} not found")
        a = stored.attempt
        if session is None:
            with ctx.db.session() as s:
                session = s.get(PracticeSession, a.session_id)
        assert session is not None and a.id is not None
        words = rebuild_words(stored, ctx.scoring_cfg)
        mode: Mode = "conversation" if session.mode == "conversation" else "drill"
        return AttemptDetail(
            attempt_id=a.id,
            session_id=a.session_id,
            mode=mode,
            accent=stored.accent,
            created_at=a.created_at,
            text=a.target_text or a.transcript or "",
            session_title=session.title,
            overall_score=a.overall_score,
            color=ctx.scoring_cfg.color(a.overall_score),
            comparable=a.scorer_version == current,
            has_audio=bool(a.audio_path) and (recordings / (a.audio_path or "")).is_file(),
            target_text=a.target_text,
            transcript=a.transcript,
            scorer_version=a.scorer_version,
            words=words,
            focus=build_focus(
                words, ctx.scoring_cfg, default_tips(), stored.accent, ctx.app_cfg.drill.max_focus
            ),
            fluency=stored_fluency(a),
        )

    @r.get("/attempts", response_model=AttemptListResponse)
    def attempts(  # pyright: ignore[reportUnusedFunction]
        limit: int = Query(default=page, ge=1, le=200),
        offset: int = Query(default=0, ge=0),
        mode: Mode | None = None,
    ) -> AttemptListResponse:
        rows, total = list_attempts(ctx.db, limit, offset, mode)
        items: list[AttemptListItem] = []
        for row in rows:
            a = row.attempt
            assert a.id is not None
            items.append(
                AttemptListItem(
                    attempt_id=a.id,
                    session_id=a.session_id,
                    mode="conversation" if row.mode == "conversation" else "drill",
                    accent="en-GB" if row.accent == "en-GB" else "en-US",
                    created_at=a.created_at,
                    text=a.target_text or a.transcript or "",
                    session_title=row.title,
                    overall_score=a.overall_score,
                    color=ctx.scoring_cfg.color(a.overall_score),
                    comparable=a.scorer_version == current,
                    has_audio=bool(a.audio_path),
                )
            )
        return AttemptListResponse(items=items, total=total, limit=limit, offset=offset)

    @r.get(
        "/attempts/{attempt_id}",
        response_model=AttemptDetail,
        responses={404: {"description": "attempt not found"}},
    )
    def attempt(attempt_id: int) -> AttemptDetail:  # pyright: ignore[reportUnusedFunction]
        return item(attempt_id)

    @r.get(
        "/attempts/{attempt_id}/audio",
        response_class=FileResponse,
        responses={
            200: {"content": {"audio/wav": {}}, "description": "the user's recording"},
            404: {"description": "no recording (never saved, or removed by retention)"},
        },
    )
    def attempt_audio(attempt_id: int) -> FileResponse:  # pyright: ignore[reportUnusedFunction]
        stored = load_attempt(ctx.db, attempt_id)
        rel = stored.attempt.audio_path if stored is not None else None
        path = (recordings / rel).resolve() if rel else None
        if path is None or recordings.resolve() not in path.parents or not path.is_file():
            raise HTTPException(404, f"no recording for attempt {attempt_id}")
        return FileResponse(path, media_type="audio/wav")

    @r.delete("/recordings", response_model=PurgeResult)
    def delete_recordings() -> PurgeResult:  # pyright: ignore[reportUnusedFunction]
        """Delete every saved recording now; the scores are kept."""
        return PurgeResult(removed=purge_recordings(ctx.db, recordings, None))

    @r.get("/phonetics/guide", response_model=GuideResponse, tags=["guide"])
    def guide() -> GuideResponse:  # pyright: ignore[reportUnusedFunction]
        """The articulation guide for Italian speakers: one card per sound, usable offline."""
        catalog = default_tips()
        return GuideResponse(tips=catalog.tip, insertions=catalog.insertion)

    return r
