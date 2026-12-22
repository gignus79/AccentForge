"""Conversation / roleplay (PRD §4.3, §5.3, §7).

REST creates, lists and ends sessions; the WebSocket carries the turns. For every turn of the
user the server runs, side by side:

  speech → transcript (local ASR) ──┬─► in-role reply (fast model, streamed) → TTS per sentence
                                    └─► pronunciation scores (local) → correction drawer (coach model)

so the partner starts talking while the corrections are still being prepared, and a failure of
one branch never blocks the other.
"""

from __future__ import annotations

import asyncio
import base64
import json
import logging
import secrets
import uuid
from pathlib import Path
from typing import Annotated, Any, Literal, Protocol, cast

from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field

from engine.api.context import EngineContext
from engine.api.deps import ClaudeAccess, Unavailable, unavailable
from engine.asr.whisper import Transcript
from engine.core.analytics import sound_stats
from engine.core.audio import Wave, decode_wav, encode_wav, peak_dbfs, save_wav
from engine.core.config import Accent
from engine.core.models import ComponentNotReadyError
from engine.core.scenarios import ScenarioInfo, default_scenarios, scenario_info
from engine.core.timeutil import UtcDatetime
from engine.db.analytics_repo import phoneme_observations
from engine.db.attempts_repo import save_attempt, stored_fluency
from engine.db.conversation_repo import (
    add_turn,
    create_conversation,
    end_conversation,
    get_conversation,
    list_conversations,
    list_turns,
    load_turn_analyses,
    save_turn_analysis,
    session_attempts,
    set_history_summary,
    set_turn_attempt,
)
from engine.db.models import ConversationTurn, PracticeSession
from engine.db.usage_repo import record_llm_call, session_cost
from engine.fluency.metrics import FluencyMetrics, compute_fluency
from engine.llm.client import FailureReason, LlmError, LlmResult
from engine.llm.coaching import UNAVAILABLE_MESSAGES, candidates_from_words
from engine.llm.conversation import (
    HISTORY_SUMMARY_SYSTEM_PROMPT,
    SentenceSplitter,
    SessionStats,
    Turn,
    WeakSound,
    analysis_system_prompt,
    analysis_user_prompt,
    build_messages,
    history_summary_messages,
    local_summary,
    reply_system_prompt,
    sanitize_analysis,
    sanitize_summary,
    speakable,
    summary_system_prompt,
    summary_user_prompt,
)
from engine.llm.schemas import (
    ConversationTurnAnalysis,
    GrammarIssue,
    SessionSummary,
    SummaryPoint,
)
from engine.phonetics.long_form import score_long
from engine.phonetics.results import Color, SentenceScore
from engine.phonetics.tips import FocusItem, build_focus, default_tips
from engine.phonetics.version import scorer_version
from engine.tts.cache import TtsCache, cache_key

log = logging.getLogger(__name__)

# WebSocket close codes (4000-4999 are free for applications).
_WS_UNAUTHORIZED = 4401
_WS_NOT_FOUND = 4404

TurnProblem = Literal[
    "audio_unreadable",
    "audio_too_short",
    "audio_too_long",
    "audio_too_quiet",
    "no_speech",
    "asr_not_ready",
    "text_invalid",
    "session_ended",
    "bad_message",
]

_TURN_PROBLEMS_IT: dict[TurnProblem, str] = {
    "audio_unreadable": "La registrazione non è leggibile. Riprova.",
    "audio_too_short": "La registrazione è troppo breve. Tieni premuto mentre parli.",
    "audio_too_long": "Il turno è troppo lungo: resta sotto i 30 secondi.",
    "audio_too_quiet": "Non ti ho sentito: avvicinati al microfono e riprova.",
    "no_speech": "Non ho riconosciuto parole in inglese. Riprova parlando un po' più forte.",
    "asr_not_ready": "Il riconoscimento vocale si sta ancora caricando. Riprova tra qualche secondo.",
    "text_invalid": "Il messaggio è vuoto o troppo lungo.",
    "session_ended": "Questa conversazione è terminata: avviane una nuova.",
    "bad_message": "Messaggio non riconosciuto.",
}


class _Asr(Protocol):
    def transcribe(self, wav: Wave) -> Transcript: ...


class _Scorer(Protocol):
    def score(self, wav: Wave, text: str, accent: Accent) -> SentenceScore: ...


class _Synth(Protocol):
    def synthesize(
        self, text: str, accent: Accent, voice: str | None, speed: float, sample_rate: int
    ) -> Wave: ...


# ---- REST models --------------------------------------------------------------------------


class ConversationCreate(BaseModel):
    scenario_id: str | None = None
    custom_prompt: str | None = None  # free scenario described by the user
    accent: Accent | None = None  # default: the user's accent


class TurnOut(BaseModel):
    turn_id: int
    idx: int
    role: Literal["user", "assistant"]
    text: str
    attempt_id: int | None
    overall_score: float | None
    color: Color | None
    fluency: FluencyMetrics | None
    analysis: ConversationTurnAnalysis | None


class PracticeSound(BaseModel):
    key: str
    tip_id: str | None
    title_it: str
    keyword: str | None
    phonemes: list[str]
    mean_score: float
    count: int  # how many times the sound was scored in this session
    examples: list[str]


class SummaryOut(BaseModel):
    source: Literal["claude", "local"]  # local = built from the numbers, Claude was not available
    overview_it: str
    points: list[SummaryPoint]
    practice_sounds: list[PracticeSound]  # "allena questi suoni": from the scorer, never Claude
    unavailable: Unavailable | None


class ConversationDetail(BaseModel):
    session_id: int
    title: str
    scenario_id: str | None
    custom_prompt: str | None
    accent: Accent
    started_at: UtcDatetime
    ended_at: UtcDatetime | None
    turns: list[TurnOut]
    cost_usd: float
    summary: SummaryOut | None


class ConversationStart(BaseModel):
    status: Literal["ok", "unavailable"]
    unavailable: Unavailable | None
    conversation: ConversationDetail | None


class ConversationListItem(BaseModel):
    session_id: int
    title: str
    scenario_id: str | None
    accent: Accent
    started_at: UtcDatetime
    ended_at: UtcDatetime | None
    user_turns: int
    mean_score: float | None


# ---- WebSocket protocol -------------------------------------------------------------------
# The client sends a binary frame (the WAV of a spoken turn) or one of the JSON messages below.


class TextTurnMessage(BaseModel):
    type: Literal["text"] = "text"
    text: str


class PingMessage(BaseModel):
    type: Literal["ping"] = "ping"


class ReadyEvent(BaseModel):
    type: Literal["ready"] = "ready"
    session_id: int


class PongEvent(BaseModel):
    type: Literal["pong"] = "pong"


class TranscriptEvent(BaseModel):
    type: Literal["transcript"] = "transcript"
    turn_id: int
    turn_idx: int
    text: str
    spoken: bool  # False for a typed turn
    fluency: FluencyMetrics | None


class PronunciationEvent(BaseModel):
    type: Literal["pronunciation"] = "pronunciation"
    turn_id: int
    attempt_id: int
    result: SentenceScore
    focus: list[FocusItem]


class ReplyTextDeltaEvent(BaseModel):
    type: Literal["reply_text_delta"] = "reply_text_delta"
    text: str


class ReplyAudioChunkEvent(BaseModel):
    type: Literal["reply_audio_chunk"] = "reply_audio_chunk"
    seq: int
    text: str  # the sentence this chunk speaks
    sample_rate: int
    audio_b64: str  # 16-bit PCM WAV, base64


class ReplyDoneEvent(BaseModel):
    type: Literal["reply_done"] = "reply_done"
    turn_id: int
    turn_idx: int
    text: str


class AnalysisReadyEvent(BaseModel):
    type: Literal["analysis_ready"] = "analysis_ready"
    turn_id: int
    analysis: ConversationTurnAnalysis


class AnalysisUnavailableEvent(BaseModel):
    type: Literal["analysis_unavailable"] = "analysis_unavailable"
    turn_id: int
    reason: FailureReason
    message: str


class CostEvent(BaseModel):
    type: Literal["cost"] = "cost"
    session_usd: float
    spend_warning: bool


class TurnDoneEvent(BaseModel):
    type: Literal["turn_done"] = "turn_done"
    turn_id: int | None


class ErrorEvent(BaseModel):
    type: Literal["error"] = "error"
    scope: Literal["turn", "reply", "audio"]
    code: TurnProblem | FailureReason | Literal["tts_not_ready"]
    message: str  # Italian text for the UI


ServerEvent = Annotated[
    ReadyEvent
    | PongEvent
    | TranscriptEvent
    | PronunciationEvent
    | ReplyTextDeltaEvent
    | ReplyAudioChunkEvent
    | ReplyDoneEvent
    | AnalysisReadyEvent
    | AnalysisUnavailableEvent
    | CostEvent
    | TurnDoneEvent
    | ErrorEvent,
    Field(discriminator="type"),
]
ClientMessage = Annotated[TextTurnMessage | PingMessage, Field(discriminator="type")]


class ConversationProtocol(BaseModel):
    """Schema carrier: puts the WebSocket message types into the generated API contract."""

    server_events: list[ServerEvent]
    client_messages: list[ClientMessage]


class Emit(Protocol):
    async def __call__(self, event: BaseModel) -> None: ...


# ---- router -------------------------------------------------------------------------------


def conversation_router(ctx: EngineContext) -> APIRouter:
    r = APIRouter(tags=["conversation"])
    cfg = ctx.app_cfg.conversation
    llm_cfg = ctx.app_cfg.llm
    sr = ctx.scoring_cfg.acoustic.sample_rate
    recordings = ctx.app_cfg.data_path(ctx.app_cfg.storage.recordings_dir)
    tts_cache = TtsCache(ctx.app_cfg.data_path(ctx.app_cfg.storage.tts_cache_dir))
    version = scorer_version(ctx.scoring_cfg)

    # ---- helpers ----------------------------------------------------------------------------

    def accent_of(session: PracticeSession) -> Accent:
        return "en-GB" if session.accent == "en-GB" else "en-US"

    def system_for(session: PracticeSession) -> str:
        catalog = default_scenarios()
        scenario = catalog.get(session.scenario_id) if session.scenario_id else None
        return reply_system_prompt(
            persona=scenario.persona if scenario else catalog.custom.persona,
            goal=scenario.goal if scenario else catalog.custom.goal,
            level=scenario.level if scenario else catalog.custom.level,
            accent=accent_of(session),
            custom_prompt=session.custom_prompt,
        )

    def practice_sounds(session_id: int) -> list[PracticeSound]:
        stats = sound_stats(
            phoneme_observations(ctx.db, version=version, session_id=session_id),
            default_tips(),
            min_observations=cfg.min_phoneme_observations,
            max_confusions=1,
            max_examples=ctx.app_cfg.analytics.max_examples,
        )
        return [
            PracticeSound(
                key=s.key,
                tip_id=s.tip_id,
                title_it=s.title_it,
                keyword=s.keyword,
                phonemes=s.phonemes,
                mean_score=s.mean_score,
                count=s.count,
                examples=s.examples,
            )
            for s in stats
            if s.error_count > 0
        ][: cfg.practice_phonemes]

    def detail(session: PracticeSession) -> ConversationDetail:
        assert session.id is not None
        analyses = load_turn_analyses(ctx.db, session.id)
        attempts = {a.id: a for a in session_attempts(ctx.db, session.id)}
        turns: list[TurnOut] = []
        for t in list_turns(ctx.db, session.id):
            assert t.id is not None
            attempt = attempts.get(t.attempt_id) if t.attempt_id is not None else None
            turns.append(
                TurnOut(
                    turn_id=t.id,
                    idx=t.idx,
                    role="user" if t.role == "user" else "assistant",
                    text=t.text,
                    attempt_id=t.attempt_id,
                    overall_score=attempt.overall_score if attempt else None,
                    color=ctx.scoring_cfg.color(attempt.overall_score) if attempt else None,
                    fluency=stored_fluency(attempt) if attempt else None,
                    analysis=analyses.get(t.id),
                )
            )
        return ConversationDetail(
            session_id=session.id,
            title=session.title or default_scenarios().custom.title_it,
            scenario_id=session.scenario_id,
            custom_prompt=session.custom_prompt,
            accent=accent_of(session),
            started_at=session.started_at,
            ended_at=session.ended_at,
            turns=turns,
            cost_usd=session_cost(ctx.db, session.id, llm_cfg),
            summary=(
                SummaryOut.model_validate_json(session.summary_json)
                if session.summary_json
                else None
            ),
        )

    def record(session_id: int, purpose: str, res: LlmResult[Any]) -> None:
        record_llm_call(
            ctx.db,
            session_id=session_id,
            purpose=purpose,
            model=res.model,
            usage=res.usage,
            latency_ms=res.latency_ms,
        )

    def component(name: Literal["asr", "scorer", "tts"]) -> object | None:
        """The loaded component, or None (and its loading is started) when it is not ready."""
        try:
            return ctx.models.get(name)
        except ComponentNotReadyError as exc:
            if exc.status == "not_loaded":
                ctx.models.load(name)
            return None

    # ---- REST -------------------------------------------------------------------------------

    @r.get("/conversations/scenarios", response_model=list[ScenarioInfo])
    def scenarios() -> list[ScenarioInfo]:  # pyright: ignore[reportUnusedFunction]
        return [scenario_info(s) for s in default_scenarios().scenario]

    @r.get("/conversations/protocol", response_model=ConversationProtocol)
    def protocol() -> ConversationProtocol:  # pyright: ignore[reportUnusedFunction]
        """Documents the WebSocket messages of /conversations/{id} (always answers empty lists)."""
        return ConversationProtocol(server_events=[], client_messages=[])

    @r.get("/conversations", response_model=list[ConversationListItem])
    def conversations() -> list[ConversationListItem]:  # pyright: ignore[reportUnusedFunction]
        out: list[ConversationListItem] = []
        for row in list_conversations(ctx.db, ctx.app_cfg.analytics.history_page_size):
            s = row.session
            assert s.id is not None
            out.append(
                ConversationListItem(
                    session_id=s.id,
                    title=s.title or default_scenarios().custom.title_it,
                    scenario_id=s.scenario_id,
                    accent=accent_of(s),
                    started_at=s.started_at,
                    ended_at=s.ended_at,
                    user_turns=row.user_turns,
                    mean_score=row.mean_score,
                )
            )
        return out

    @r.post("/conversations", response_model=ConversationStart)
    def create(req: ConversationCreate) -> ConversationStart:  # pyright: ignore[reportUnusedFunction]
        """Start a roleplay from a preset scenario or from the user's own description.

        The conversation needs Claude (PRD §4.6): without a usable key nothing is created and the
        answer says why.
        """
        custom = " ".join((req.custom_prompt or "").split())
        if bool(req.scenario_id) == bool(custom):
            raise HTTPException(422, "give either scenario_id or custom_prompt")
        if len(custom) > cfg.custom_prompt_max_chars:
            raise HTTPException(422, f"custom_prompt longer than {cfg.custom_prompt_max_chars}")
        catalog = default_scenarios()
        scenario = catalog.get(req.scenario_id) if req.scenario_id else None
        if req.scenario_id and scenario is None:
            raise HTTPException(404, f"scenario {req.scenario_id!r} not found")

        access = ClaudeAccess(ctx)
        if access.problem is not None:
            return ConversationStart(
                status="unavailable", unavailable=unavailable(access.problem), conversation=None
            )
        accent = req.accent or access.settings.accent
        opening_call: LlmResult[str] | None = None
        if scenario is not None:
            opening, title = scenario.opening[accent], scenario.title_it
        else:
            try:
                opening_call = access.client.stream_text(
                    model=access.settings.fast_model,
                    system=reply_system_prompt(
                        persona=catalog.custom.persona,
                        goal=catalog.custom.goal,
                        level=catalog.custom.level,
                        accent=accent,
                        custom_prompt=custom,
                    ),
                    messages=build_messages([]),
                    max_tokens=llm_cfg.conversation_opening.max_tokens,
                    effort=llm_cfg.conversation_opening.effort,
                    on_delta=lambda _piece: None,
                )
            except LlmError as exc:
                return ConversationStart(
                    status="unavailable", unavailable=unavailable(exc.reason), conversation=None
                )
            opening, title = speakable(opening_call.parsed), catalog.custom.title_it

        session_id = create_conversation(
            ctx.db,
            accent=accent,
            title=title,
            scenario_id=scenario.id if scenario else None,
            custom_prompt=custom or None,
            opening_text=opening,
        )
        if opening_call is not None:
            record(session_id, "conversation_opening", opening_call)
        session = get_conversation(ctx.db, session_id)
        assert session is not None
        return ConversationStart(status="ok", unavailable=None, conversation=detail(session))

    @r.get(
        "/conversations/{session_id}",
        response_model=ConversationDetail,
        responses={404: {"description": "conversation not found"}},
    )
    def get(session_id: int) -> ConversationDetail:  # pyright: ignore[reportUnusedFunction]
        session = get_conversation(ctx.db, session_id)
        if session is None:
            raise HTTPException(404, f"conversation {session_id} not found")
        return detail(session)

    @r.post(
        "/conversations/{session_id}/end",
        response_model=ConversationDetail,
        responses={404: {"description": "conversation not found"}},
    )
    def end(session_id: int) -> ConversationDetail:  # pyright: ignore[reportUnusedFunction]
        """Close the session and write its wrap-up: up to three points to work on and the sounds
        to practise. Calling it again returns the same summary."""
        session = get_conversation(ctx.db, session_id)
        if session is None:
            raise HTTPException(404, f"conversation {session_id} not found")
        if session.summary_json:
            return detail(session)

        sounds = practice_sounds(session_id)
        analyses = load_turn_analyses(ctx.db, session_id)
        attempts = session_attempts(ctx.db, session_id)
        corrections: list[GrammarIssue] = [i for a in analyses.values() for i in a.issues]
        fluency = [f for f in (stored_fluency(a) for a in attempts) if f is not None]
        scores = [a.overall_score for a in attempts]
        stats = SessionStats(
            scenario_title=session.title or "",
            user_turns=sum(t.role == "user" for t in list_turns(ctx.db, session_id)),
            corrections=corrections,
            weak_sounds=[
                WeakSound(s.title_it, s.phonemes, s.mean_score, s.count, s.examples) for s in sounds
            ],
            fluency=fluency,
            mean_pronunciation=round(sum(scores) / len(scores), 1) if scores else None,
        )
        sum_cfg = llm_cfg.session_summary
        summary: SessionSummary | None = None
        problem: Unavailable | None = None
        access = ClaudeAccess(ctx)
        if stats.user_turns == 0:
            pass  # nothing to summarise: no call
        elif access.problem is not None:
            problem = unavailable(access.problem)
        else:
            try:
                res = access.client.parse(
                    model=access.settings.coach_model,
                    system=summary_system_prompt(access.settings.explanation_language, sum_cfg),
                    user=summary_user_prompt(stats),
                    output_type=SessionSummary,
                    max_tokens=sum_cfg.max_tokens,
                    effort=sum_cfg.effort,
                )
                record(session_id, "session_summary", res)
                summary = sanitize_summary(res.parsed, sum_cfg)
            except LlmError as exc:
                problem = unavailable(exc.reason)
        final = summary or local_summary(stats, sum_cfg.max_points)
        out = SummaryOut(
            source="claude" if summary else "local",
            overview_it=final.overview_it,
            points=final.points,
            practice_sounds=sounds,
            unavailable=problem,
        )
        end_conversation(ctx.db, session_id, out.model_dump_json())
        session = get_conversation(ctx.db, session_id)
        assert session is not None
        return detail(session)

    # ---- one turn ---------------------------------------------------------------------------

    async def speak(text: str, accent: Accent, voice: str, speed: float) -> bytes | None:
        """WAV of one sentence, from the cache when it is a known line; None if TTS is not ready."""
        tts_cfg = ctx.app_cfg.tts
        key = cache_key(text, accent, voice, speed, tts_cfg.cache_version)
        cached = tts_cache.get(key)
        if cached is not None:
            return cached
        synth = cast(_Synth | None, component("tts"))
        if synth is None:
            return None
        wav = await ctx.jobs.run(
            lambda: synth.synthesize(text, accent, voice, speed, tts_cfg.sample_rate)
        )
        return encode_wav(wav, tts_cfg.sample_rate)

    async def reply_branch(
        session: PracticeSession, access: ClaudeAccess, emit: Emit
    ) -> ConversationTurn | None:
        """Stream the partner's reply as text and as audio, sentence by sentence."""
        assert session.id is not None
        sid = session.id
        accent = accent_of(session)
        turns = list_turns(ctx.db, sid)
        upto = session.history_summary_upto or 0
        history = [
            Turn("user" if t.role == "user" else "assistant", t.text)
            for t in turns
            if t.idx >= upto
        ]
        messages = build_messages(history, session.history_summary)
        voice = access.settings.tts_voice[accent]
        speed = access.settings.tts_speed

        loop = asyncio.get_running_loop()
        deltas: asyncio.Queue[str | None] = asyncio.Queue()
        sentences: asyncio.Queue[str | None] = asyncio.Queue()
        rep_cfg = llm_cfg.conversation_reply

        def on_delta(piece: str) -> None:  # called on the worker thread
            loop.call_soon_threadsafe(deltas.put_nowait, piece)

        def call() -> LlmResult[str]:
            try:
                return access.client.stream_text(
                    model=access.settings.fast_model,
                    system=system_for(session),
                    messages=messages,
                    max_tokens=rep_cfg.max_tokens,
                    effort=rep_cfg.effort,
                    on_delta=on_delta,
                )
            finally:
                loop.call_soon_threadsafe(deltas.put_nowait, None)

        async def voice_worker() -> None:
            seq = 0
            warned = False
            while (sentence := await sentences.get()) is not None:
                text = speakable(sentence)
                if not text:
                    continue
                audio = await speak(text, accent, voice, speed)
                if audio is None:
                    if not warned:
                        warned = True
                        await emit(
                            ErrorEvent(
                                scope="audio",
                                code="tts_not_ready",
                                message="La voce si sta ancora caricando: per ora leggi la risposta.",
                            )
                        )
                    continue
                await emit(
                    ReplyAudioChunkEvent(
                        seq=seq,
                        text=text,
                        sample_rate=ctx.app_cfg.tts.sample_rate,
                        audio_b64=base64.b64encode(audio).decode("ascii"),
                    )
                )
                seq += 1

        llm_task = loop.run_in_executor(None, call)
        speaker = asyncio.create_task(voice_worker())
        splitter = SentenceSplitter(cfg.tts_min_sentence_chars)
        while (piece := await deltas.get()) is not None:
            await emit(ReplyTextDeltaEvent(text=piece))
            for sentence in splitter.feed(piece):
                sentences.put_nowait(sentence)
        try:
            res = await llm_task
        except LlmError as exc:
            sentences.put_nowait(None)
            await speaker
            await emit(
                ErrorEvent(scope="reply", code=exc.reason, message=UNAVAILABLE_MESSAGES[exc.reason])
            )
            return None
        for sentence in splitter.flush():
            sentences.put_nowait(sentence)
        sentences.put_nowait(None)
        await speaker

        text = speakable(res.parsed)
        turn = add_turn(ctx.db, sid, "assistant", text)
        record(sid, "conversation_reply", res)
        assert turn.id is not None
        await emit(ReplyDoneEvent(turn_id=turn.id, turn_idx=turn.idx, text=text))
        return turn

    async def analysis_branch(
        session: PracticeSession,
        access: ClaudeAccess,
        turn: ConversationTurn,
        partner_said: str | None,
        wav: Wave | None,
        transcript: Transcript | None,
        fluency: FluencyMetrics | None,
        emit: Emit,
    ) -> None:
        """Score the pronunciation locally, then ask the coach model for the correction drawer."""
        assert session.id is not None and turn.id is not None
        sid, turn_id = session.id, turn.id
        accent = accent_of(session)
        an_cfg = llm_cfg.turn_analysis
        attempt_id: int | None = None
        result: SentenceScore | None = None

        scorer = cast(_Scorer | None, component("scorer"))
        if wav is not None and transcript is not None and scorer is not None:
            try:
                result = await ctx.jobs.run(
                    lambda: score_long(
                        scorer,
                        wav,
                        transcript.words,
                        accent,
                        ctx.scoring_cfg,
                        max_words=cfg.score_max_words,
                        split_gap_ms=cfg.score_split_gap_ms,
                        pad_ms=cfg.score_pad_ms,
                    )
                )
            except Exception:
                log.exception("scoring of a conversation turn failed")
            if result is not None and result.words:
                rel = Path(str(sid)) / f"{uuid.uuid4().hex}.wav"
                save_wav(recordings / rel, wav, sr)
                attempt_id = save_attempt(
                    ctx.db, sid, None, str(rel), result, transcript=turn.text, fluency=fluency
                )
                set_turn_attempt(ctx.db, turn_id, attempt_id)
                await emit(
                    PronunciationEvent(
                        turn_id=turn_id,
                        attempt_id=attempt_id,
                        result=result,
                        focus=build_focus(
                            result.words,
                            ctx.scoring_cfg,
                            default_tips(),
                            accent,
                            ctx.app_cfg.drill.max_focus,
                        ),
                    )
                )

        candidates = (
            candidates_from_words(result.words, ctx.scoring_cfg, an_cfg.max_candidates)
            if result is not None
            else []
        )
        try:
            res = await asyncio.to_thread(
                lambda: access.client.parse(
                    model=access.settings.coach_model,
                    system=analysis_system_prompt(
                        accent, access.settings.explanation_language, an_cfg
                    ),
                    user=analysis_user_prompt(turn.text, partner_said, candidates),
                    output_type=ConversationTurnAnalysis,
                    max_tokens=an_cfg.max_tokens,
                    effort=an_cfg.effort,
                )
            )
        except LlmError as exc:
            await emit(
                AnalysisUnavailableEvent(
                    turn_id=turn_id, reason=exc.reason, message=UNAVAILABLE_MESSAGES[exc.reason]
                )
            )
            return
        analysis = sanitize_analysis(res.parsed, turn.text, candidates, an_cfg)
        save_turn_analysis(ctx.db, turn_id, attempt_id, res.model, analysis)
        record(sid, "turn_analysis", res)
        await emit(AnalysisReadyEvent(turn_id=turn_id, analysis=analysis))

    async def compact_history(session_id: int, access: ClaudeAccess) -> None:
        """Summarise old turns with the fast model once the verbatim history is too long."""
        session = get_conversation(ctx.db, session_id)
        if session is None:
            return
        upto = session.history_summary_upto or 0
        live = [t for t in list_turns(ctx.db, session_id) if t.idx >= upto]
        if len(live) <= cfg.history_max_turns:
            return
        old = live[: len(live) - cfg.history_keep_turns]
        h_cfg = llm_cfg.history_summary
        try:
            res = await asyncio.to_thread(
                lambda: access.client.stream_text(
                    model=access.settings.fast_model,
                    system=HISTORY_SUMMARY_SYSTEM_PROMPT,
                    messages=history_summary_messages(
                        [Turn("user" if t.role == "user" else "assistant", t.text) for t in old],
                        session.history_summary,
                    ),
                    max_tokens=h_cfg.max_tokens,
                    effort=h_cfg.effort,
                    on_delta=lambda _piece: None,
                )
            )
        except LlmError:
            return  # keep the full history: only costs more tokens
        record(session_id, "history_summary", res)
        set_history_summary(ctx.db, session_id, res.parsed, old[-1].idx + 1)

    async def run_turn(session_id: int, payload: bytes | str, emit: Emit) -> None:
        """One turn of the user: ``payload`` is the WAV of what they said, or typed text."""

        async def fail(code: TurnProblem) -> None:
            await emit(ErrorEvent(scope="turn", code=code, message=_TURN_PROBLEMS_IT[code]))
            await emit(TurnDoneEvent(turn_id=None))

        session = get_conversation(ctx.db, session_id)
        if session is None or session.ended_at is not None:
            return await fail("session_ended")
        access = ClaudeAccess(ctx)
        if access.problem is not None:
            await emit(
                ErrorEvent(
                    scope="reply",
                    code=access.problem,
                    message=UNAVAILABLE_MESSAGES[access.problem],
                )
            )
            await emit(TurnDoneEvent(turn_id=None))
            return None

        wav: Wave | None = None
        transcript: Transcript | None = None
        fluency: FluencyMetrics | None = None
        if isinstance(payload, bytes):
            try:
                wav = decode_wav(payload, sr)
            except Exception:
                return await fail("audio_unreadable")
            seconds = len(wav) / sr
            if seconds < cfg.min_seconds:
                return await fail("audio_too_short")
            if seconds > cfg.max_seconds:
                return await fail("audio_too_long")
            if peak_dbfs(wav) < cfg.min_peak_dbfs:
                return await fail("audio_too_quiet")
            asr = cast(_Asr | None, component("asr"))
            if asr is None:
                return await fail("asr_not_ready")
            audio = wav
            transcript = await ctx.jobs.run(lambda: asr.transcribe(audio))
            text = " ".join(transcript.text.split())
            if not text or not transcript.words:
                return await fail("no_speech")
            fluency = compute_fluency(transcript.words, ctx.app_cfg.fluency)
        else:
            text = " ".join(payload.split())
            if not text or len(text) > cfg.max_text_chars:
                return await fail("text_invalid")

        previous = list_turns(ctx.db, session_id)
        partner_said = next((t.text for t in reversed(previous) if t.role == "assistant"), None)
        turn = add_turn(ctx.db, session_id, "user", text)
        assert turn.id is not None
        await emit(
            TranscriptEvent(
                turn_id=turn.id,
                turn_idx=turn.idx,
                text=text,
                spoken=wav is not None,
                fluency=fluency,
            )
        )
        await asyncio.gather(
            reply_branch(session, access, emit),
            analysis_branch(session, access, turn, partner_said, wav, transcript, fluency, emit),
        )
        after = ClaudeAccess(ctx)
        await emit(
            CostEvent(
                session_usd=session_cost(ctx.db, session_id, llm_cfg),
                spend_warning=after.spend_warning,
            )
        )
        await emit(TurnDoneEvent(turn_id=turn.id))
        await compact_history(session_id, access)
        return None

    # ---- WebSocket --------------------------------------------------------------------------

    @r.websocket("/conversations/{session_id}")
    async def conversation_socket(  # pyright: ignore[reportUnusedFunction]
        websocket: WebSocket, session_id: int, token: str = ""
    ) -> None:
        # The HTTP token middleware does not see WebSockets, and browsers cannot set headers on
        # them: the token travels in the query string and is checked here, like the origin.
        origin = websocket.headers.get("origin")
        allowed_origin = origin is None or origin in ctx.app_cfg.server.cors_origins
        if not allowed_origin or not secrets.compare_digest(token.encode(), ctx.token.encode()):
            await websocket.close(code=_WS_UNAUTHORIZED)
            return
        if get_conversation(ctx.db, session_id) is None:
            await websocket.close(code=_WS_NOT_FOUND)
            return
        await websocket.accept()

        async def emit(event: BaseModel) -> None:
            await websocket.send_text(event.model_dump_json())

        await emit(ReadyEvent(session_id=session_id))
        try:
            while True:
                message = await websocket.receive()
                if message["type"] == "websocket.disconnect":
                    break
                data = message.get("bytes")
                if data is not None:
                    await run_turn(session_id, data, emit)
                    continue
                try:
                    body = json.loads(message.get("text") or "")
                    kind = body.get("type") if isinstance(body, dict) else None
                except ValueError:
                    kind, body = None, {}
                if kind == "ping":
                    await emit(PongEvent())
                elif kind == "text" and isinstance(body.get("text"), str):
                    await run_turn(session_id, cast(str, body["text"]), emit)
                else:
                    await emit(
                        ErrorEvent(
                            scope="turn",
                            code="bad_message",
                            message=_TURN_PROBLEMS_IT["bad_message"],
                        )
                    )
        except WebSocketDisconnect:
            pass  # the UI went away mid-turn: what was already saved stays

    return r
