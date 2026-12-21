"""Drill endpoints (PRD §5.2, §7).

POST /drill/attempts scores a recording locally; GET /drill/attempts/{id}/feedback adds Claude's
coaching separately, so the colors never wait for the network.
"""

from __future__ import annotations

import uuid
from pathlib import Path
from typing import Annotated, Literal, Protocol, cast

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from pydantic import BaseModel

from engine.api.context import EngineContext
from engine.api.deps import require_component
from engine.core.audio import Wave, decode_wav, peak_dbfs, save_wav
from engine.core.config import Accent
from engine.db.attempts_repo import (
    SessionNotFoundError,
    ensure_drill_session,
    load_attempt,
    load_feedback,
    previous_score,
    save_attempt,
    save_feedback,
)
from engine.db.settings_repo import load_settings
from engine.db.usage_repo import record_llm_call, spend_status
from engine.llm.client import FailureReason, LlmError
from engine.llm.coaching import (
    UNAVAILABLE_MESSAGES,
    candidate_issues,
    sanitize,
    system_prompt,
    user_prompt,
)
from engine.llm.schemas import DrillFeedback
from engine.phonetics.g2p import tokenize_words
from engine.phonetics.results import SentenceScore

AudioProblem = Literal["audio_unreadable", "audio_too_short", "audio_too_long", "audio_too_quiet"]


class _Scorer(Protocol):
    def score(self, wav: Wave, text: str, accent: Accent) -> SentenceScore: ...


class DrillAttemptResponse(BaseModel):
    attempt_id: int
    session_id: int
    previous_overall_score: float | None  # same sentence, same session
    result: SentenceScore


class AudioError(BaseModel):
    code: AudioProblem
    message: str


class DrillFeedbackResponse(BaseModel):
    status: Literal["ok", "unavailable"]
    feedback: DrillFeedback | None
    reason: FailureReason | None  # why the coaching is unavailable
    message: str | None  # Italian text for the UI when unavailable
    spend_warning: bool  # monthly Claude spending is near the user's limit


def _audio_error(code: AudioProblem, message: str) -> HTTPException:
    return HTTPException(422, detail=AudioError(code=code, message=message).model_dump())


def drill_router(ctx: EngineContext) -> APIRouter:
    r = APIRouter(tags=["drill"])
    cfg = ctx.app_cfg.drill
    sr = ctx.scoring_cfg.acoustic.sample_rate
    max_s = ctx.scoring_cfg.audio.max_seconds_drill
    recordings = ctx.app_cfg.data_path(ctx.app_cfg.storage.recordings_dir)

    @r.post(
        "/drill/attempts",
        response_model=DrillAttemptResponse,
        responses={422: {"model": AudioError}, 503: {"description": "scorer not ready"}},
    )
    async def create_attempt(  # pyright: ignore[reportUnusedFunction]
        audio: Annotated[UploadFile, File(description="WAV, ideally PCM 16 kHz mono 16-bit")],
        target_text: Annotated[str, Form()],
        accent: Annotated[Accent | None, Form()] = None,
        session_id: Annotated[int | None, Form()] = None,
    ) -> DrillAttemptResponse:
        text = " ".join(target_text.split())
        n_words = len(tokenize_words(text))
        if not 1 <= n_words <= cfg.max_words:
            raise HTTPException(422, f"target_text must have 1-{cfg.max_words} words")
        accent = accent or load_settings(ctx.db, ctx.app_cfg.user_defaults).accent

        try:
            wav = decode_wav(await audio.read(), sr)
        except Exception as exc:
            raise _audio_error("audio_unreadable", "not a readable WAV file") from exc
        seconds = len(wav) / sr
        if seconds < cfg.min_seconds:
            raise _audio_error("audio_too_short", f"{seconds:.1f} s < {cfg.min_seconds} s")
        if seconds > max_s:
            raise _audio_error("audio_too_long", f"{seconds:.1f} s > {max_s} s")
        if peak_dbfs(wav) < cfg.min_peak_dbfs:
            raise _audio_error("audio_too_quiet", f"peak below {cfg.min_peak_dbfs} dBFS")

        try:
            sid = ensure_drill_session(ctx.db, session_id, accent)
        except SessionNotFoundError as exc:
            raise HTTPException(404, f"drill session {session_id} not found") from exc

        scorer = cast(_Scorer, require_component(ctx, "scorer"))
        result = await ctx.jobs.run(lambda: scorer.score(wav, text, accent))

        rel = Path(str(sid)) / f"{uuid.uuid4().hex}.wav"
        save_wav(recordings / rel, wav, sr)
        attempt_id = save_attempt(ctx.db, sid, text, str(rel), result)
        return DrillAttemptResponse(
            attempt_id=attempt_id,
            session_id=sid,
            previous_overall_score=previous_score(ctx.db, sid, text, attempt_id),
            result=result,
        )

    fb_cfg = ctx.app_cfg.llm.drill_feedback

    def unavailable(reason: FailureReason, warning: bool = False) -> DrillFeedbackResponse:
        return DrillFeedbackResponse(
            status="unavailable",
            feedback=None,
            reason=reason,
            message=UNAVAILABLE_MESSAGES[reason],
            spend_warning=warning,
        )

    @r.get(
        "/drill/attempts/{attempt_id}/feedback",
        response_model=DrillFeedbackResponse,
        responses={404: {"description": "attempt not found"}},
    )
    def attempt_feedback(attempt_id: int) -> DrillFeedbackResponse:  # pyright: ignore[reportUnusedFunction]
        # Sync handler: FastAPI runs it in a worker thread, so the Claude call never blocks
        # the event loop.
        stored = load_attempt(ctx.db, attempt_id)
        if stored is None or stored.attempt.target_text is None:
            raise HTTPException(404, f"drill attempt {attempt_id} not found")
        settings = load_settings(ctx.db, ctx.app_cfg.user_defaults)
        spend = spend_status(ctx.db, ctx.app_cfg.llm, settings.monthly_spend_limit_usd)

        cached = load_feedback(ctx.db, attempt_id)
        if cached is not None:
            return DrillFeedbackResponse(
                status="ok",
                feedback=DrillFeedback.model_validate_json(cached.feedback_json),
                reason=None,
                message=None,
                spend_warning=spend.warning,
            )
        api_key = ctx.keys.get()
        if not api_key:
            return unavailable("no_api_key")
        if spend.blocked:
            return unavailable("spend_limit", warning=True)

        a = stored.attempt
        candidates = candidate_issues(stored, ctx.scoring_cfg, fb_cfg.max_candidates)
        assert a.id is not None and a.target_text is not None
        prev = previous_score(ctx.db, a.session_id, a.target_text, a.id)
        try:
            res = ctx.llm(api_key).parse(
                model=settings.coach_model,
                system=system_prompt(stored.accent, settings.explanation_language),
                user=user_prompt(stored, ctx.scoring_cfg, candidates, prev),
                output_type=DrillFeedback,
                max_tokens=fb_cfg.max_tokens,
                effort=fb_cfg.effort,
            )
        except LlmError as exc:
            return unavailable(exc.reason, warning=spend.warning)

        record_llm_call(
            ctx.db,
            session_id=a.session_id,
            purpose="drill_feedback",
            model=res.model,
            usage=res.usage,
            latency_ms=res.latency_ms,
        )
        feedback = sanitize(res.parsed, candidates, fb_cfg)
        save_feedback(ctx.db, attempt_id, res.model, feedback.model_dump_json())
        after = spend_status(ctx.db, ctx.app_cfg.llm, settings.monthly_spend_limit_usd)
        return DrillFeedbackResponse(
            status="ok", feedback=feedback, reason=None, message=None, spend_warning=after.warning
        )

    return r
