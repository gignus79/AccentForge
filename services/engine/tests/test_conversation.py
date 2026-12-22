"""Conversation mode: prompts and post-checks, REST lifecycle and the WebSocket turn loop.

Everything runs on fakes: no network, no models.
"""

from __future__ import annotations

import base64
import dataclasses
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlmodel import select
from starlette.websockets import WebSocketDisconnect

from engine.api.app import create_app
from engine.api.context import EngineContext
from engine.core.app_config import default_app_config
from engine.core.audio import encode_wav
from engine.core.models import ModelManager
from engine.core.scenarios import default_scenarios
from engine.db.conversation_repo import get_conversation, list_turns
from engine.db.models import Attempt, GrammarIssueRow, LlmCall
from engine.llm.client import ChatMessage, LlmError
from engine.llm.coaching import Candidate
from engine.llm.conversation import (
    HISTORY_SUMMARY_SYSTEM_PROMPT,
    OPENING_CUE,
    SentenceSplitter,
    SessionStats,
    Turn,
    WeakSound,
    build_messages,
    local_summary,
    reply_system_prompt,
    sanitize_analysis,
    sanitize_summary,
    speakable,
)
from engine.llm.schemas import (
    ConversationTurnAnalysis,
    GrammarIssue,
    PhonemeIssue,
    SessionSummary,
    SummaryPoint,
)
from tests.conftest import TOKEN, make_ctx
from tests.fakes import KEY, SR, THINK, FakeAsr, FakeTTS, LexiconScorer, ScriptedLlm, tone

LLM_CFG = default_app_config().llm
REPLY = "That sounds great to me. What would you like to do next?"

ANALYSIS = ConversationTurnAnalysis(
    issues=[
        GrammarIssue(
            span="I think so",
            category="vocabulary",
            correction="I believe so",
            explanation_it="In un colloquio suona più sicuro.",
        ),
        GrammarIssue(  # not in the transcript: Claude made it up
            span="yesterday I go",
            category="tense",
            correction="yesterday I went",
            explanation_it="Passato semplice.",
        ),
    ],
    natural_version="I believe so.",
    pronunciation_focus=[
        PhonemeIssue(
            word="think",
            expected_ipa="θ",
            detected_ipa="d",  # the scorer said t: its value wins
            tip_it="Punta della lingua tra i denti e soffia.",
        ),
        PhonemeIssue(  # "so" was green: not in the scorer data
            word="so", expected_ipa="s", detected_ipa="z", tip_it="Non vibrare le corde vocali."
        ),
    ],
)
SUMMARY = SessionSummary(
    overview_it="Conversazione scorrevole, con qualche incertezza sul suono th.",
    points=[
        SummaryPoint(title_it="Il suono th", detail_it="In think la lingua resta dietro i denti."),
        SummaryPoint(title_it="Lessico", detail_it="I believe so è più formale di I think so."),
        SummaryPoint(title_it="  ", detail_it="vuoto"),
        SummaryPoint(title_it="Ritmo", detail_it="Buono."),
        SummaryPoint(title_it="Quarto", detail_it="Di troppo."),
    ],
)


# ---- prompts and post-checks -------------------------------------------------------------


def test_reply_prompt_carries_the_scene_and_the_accent() -> None:
    scenario = default_scenarios().get("job-interview")
    assert scenario is not None
    prompt = reply_system_prompt(
        persona=scenario.persona,
        goal=scenario.goal,
        level=scenario.level,
        accent="en-GB",
        custom_prompt=None,
    )
    assert scenario.persona in prompt and scenario.goal in prompt
    assert "British English" in prompt and "colour" in prompt and "{" not in prompt
    assert "text-to-speech" in prompt and "Never correct" in prompt

    custom = reply_system_prompt(
        persona="P", goal="G", level="B1", accent="en-US", custom_prompt="Sono in aeroporto"
    )
    assert "Sono in aeroporto" in custom and "American English" in custom


def test_every_scenario_has_an_opening_for_both_accents() -> None:
    catalog = default_scenarios()
    assert len({s.id for s in catalog.scenario}) == len(catalog.scenario) >= 5
    for s in catalog.scenario:
        assert set(s.opening) == {"en-US", "en-GB"}, s.id
        assert all(speakable(line) == line for line in s.opening.values()), s.id


def test_history_starts_with_a_cue_alternates_and_ends_on_the_user() -> None:
    turns = [
        Turn("assistant", "Hi, tell me about yourself."),
        Turn("user", "I am a developer."),
        Turn("user", "From Italy."),  # the reply to the previous turn failed
        Turn("assistant", "  "),
        Turn("assistant", "Great. Why this job?"),
    ]
    messages = build_messages(turns)
    assert messages == [
        ChatMessage("user", OPENING_CUE),
        ChatMessage("assistant", "Hi, tell me about yourself."),
        ChatMessage("user", "I am a developer.\nFrom Italy."),
        ChatMessage("assistant", "Great. Why this job?"),
        ChatMessage("user", "(Please continue.)"),
    ]
    assert build_messages([]) == [ChatMessage("user", OPENING_CUE)]
    with_notes = build_messages([Turn("user", "And then?")], summary="They met at a party.")
    assert with_notes == [
        ChatMessage("user", "(Earlier in this conversation: They met at a party.)\nAnd then?")
    ]


def test_sentences_are_cut_as_soon_as_they_are_complete() -> None:
    splitter = SentenceSplitter(min_chars=12)
    out: list[str] = []
    for piece in ["Sure", "! That sounds", " great to me. ", "What about", " you? I", " mean it"]:
        out.extend(splitter.feed(piece))
    assert out == ["Sure! That sounds great to me.", "What about you?"]  # "Sure!" never alone
    assert splitter.flush() == ["I mean it"] and splitter.flush() == []


def test_speakable_drops_markup_and_stage_directions() -> None:
    assert speakable("*smiles* Sure, **two** nights (checks screen) is fine. [pause]") == (
        "smiles Sure, two nights is fine."
    )


def test_analysis_is_grounded_in_the_transcript_and_the_scorer() -> None:
    candidates = [Candidate("think", "θ", "t", "substitution", 10.0)]
    clean = sanitize_analysis(ANALYSIS, "Well, I think so", candidates, LLM_CFG.turn_analysis)

    assert [i.span for i in clean.issues] == ["I think so"]
    assert clean.natural_version == "I believe so."
    assert [(p.word, p.expected_ipa, p.detected_ipa) for p in clean.pronunciation_focus] == [
        ("think", "θ", "t")
    ]

    noisy = ConversationTurnAnalysis(
        issues=[
            GrammarIssue(
                span="I think so", category="other", correction="i think so", explanation_it="x"
            ),
            GrammarIssue(
                span='"think so"', category="other", correction="guess so", explanation_it="y " * 80
            ),
            GrammarIssue(
                span="think so", category="other", correction="suppose so", explanation_it="dup"
            ),
        ],
        natural_version="   ",
        pronunciation_focus=[],
    )
    out = sanitize_analysis(noisy, "I think so", [], LLM_CFG.turn_analysis)
    assert [(i.span, i.correction) for i in out.issues] == [("think so", "guess so")]
    assert len(out.issues[0].explanation_it.split()) == LLM_CFG.turn_analysis.max_words
    assert out.natural_version == "I think so"  # empty answer: the learner's own words


def test_summary_is_capped_and_has_a_local_fallback() -> None:
    cfg = LLM_CFG.session_summary
    clean = sanitize_summary(SUMMARY, cfg)
    assert [p.title_it for p in clean.points] == ["Il suono th", "Lessico", "Ritmo"][
        : cfg.max_points
    ]

    stats = SessionStats(
        scenario_title="Colloquio di lavoro",
        user_turns=1,
        corrections=[ANALYSIS.issues[0]],
        weak_sounds=[WeakSound("TH sorda", ["θ"], 12.0, 3, ["think"])],
        fluency=[],
        mean_pronunciation=64.0,
    )
    local = local_summary(stats, max_points=3)
    assert "1 turno" in local.overview_it and "64 su 100" in local.overview_it
    assert local.points[0].title_it == "TH sorda" and "think" in local.points[0].detail_it
    assert local.points[1].title_it == "Lessico" and "1 correzione." in local.points[1].detail_it
    empty = local_summary(
        dataclasses.replace(
            stats, user_turns=0, corrections=[], weak_sounds=[], mean_pronunciation=None
        ),
        3,
    )
    assert empty.points == [] and "senza turni" in empty.overview_it


# ---- API ---------------------------------------------------------------------------------

Build = Callable[..., tuple[TestClient, EngineContext]]


@pytest.fixture
def build(tmp_path: Path) -> Iterator[Build]:
    clients: list[TestClient] = []

    def make(
        llm: ScriptedLlm,
        asr: FakeAsr | None = None,
        api_key: str | None = KEY,
        tts: FakeTTS | None = None,
        ready: tuple[str, ...] = ("asr", "scorer", "tts"),
        conversation: dict[str, int] | None = None,
    ) -> tuple[TestClient, EngineContext]:
        ctx = make_ctx(tmp_path, api_key=api_key, llm=lambda _key: llm)
        models = ModelManager(
            {
                "asr": lambda: asr or FakeAsr("I think so"),
                "scorer": lambda: LexiconScorer(THINK),
                "tts": lambda: tts or FakeTTS(),
            },
            ctx.jobs,
            lambda name: name in ready,
        )
        for name in ready:
            models.load(name).result(timeout=5)  # pyright: ignore[reportArgumentType]
        app_cfg = ctx.app_cfg
        if conversation:
            app_cfg = app_cfg.model_copy(
                update={"conversation": app_cfg.conversation.model_copy(update=conversation)}
            )
        ctx = dataclasses.replace(ctx, models=models, app_cfg=app_cfg)
        c = TestClient(create_app(ctx), headers={ctx.app_cfg.server.token_header: TOKEN})
        c.__enter__()
        clients.append(c)
        return c, ctx

    yield make
    for c in clients:
        c.__exit__(None, None, None)


def start(api: TestClient, scenario_id: str = "small-talk") -> int:
    body = api.post("/conversations", json={"scenario_id": scenario_id}).json()
    assert body["status"] == "ok", body
    return body["conversation"]["session_id"]


def take_turn(ws: Any, payload: bytes | str) -> list[dict[str, Any]]:
    if isinstance(payload, bytes):
        ws.send_bytes(payload)
    else:
        ws.send_json({"type": "text", "text": payload})
    events: list[dict[str, Any]] = []
    while True:
        event = ws.receive_json()
        events.append(event)
        if event["type"] == "turn_done":
            return events


def connect(api: TestClient, session_id: int) -> Any:
    return api.websocket_connect(f"/conversations/{session_id}?token={TOKEN}")


def kinds(events: list[dict[str, Any]]) -> list[str]:
    return [e["type"] for e in events]


def one(events: list[dict[str, Any]], kind: str) -> dict[str, Any]:
    found = [e for e in events if e["type"] == kind]
    assert len(found) == 1, kinds(events)
    return found[0]


SPEECH = encode_wav(tone(2.0), SR)


def test_scenarios_and_protocol_are_documented(build: Build) -> None:
    api, _ = build(ScriptedLlm())
    scenarios = api.get("/conversations/scenarios").json()
    assert [s["id"] for s in scenarios] == [s.id for s in default_scenarios().scenario]
    assert all(s["title_it"] and s["description_it"] and s["partner_it"] for s in scenarios)
    assert "persona" not in scenarios[0]  # the prompt text is not part of the listing

    assert api.get("/conversations/protocol").json() == {"server_events": [], "client_messages": []}
    schemas = api.get("/openapi.json").json()["components"]["schemas"]
    for name in (
        "TranscriptEvent",
        "PronunciationEvent",
        "ReplyAudioChunkEvent",
        "TextTurnMessage",
    ):
        assert name in schemas


def test_create_needs_claude_and_a_valid_request(build: Build) -> None:
    api, ctx = build(ScriptedLlm(), api_key=None)
    body = api.post("/conversations", json={"scenario_id": "travel"}).json()
    assert (body["status"], body["unavailable"]["reason"], body["conversation"]) == (
        "unavailable",
        "no_api_key",
        None,
    )
    assert api.get("/conversations").json() == []  # nothing was created

    ctx.keys.set(KEY)
    too_long = "x" * (ctx.app_cfg.conversation.custom_prompt_max_chars + 1)
    assert api.post("/conversations", json={}).status_code == 422
    assert (
        api.post("/conversations", json={"scenario_id": "travel", "custom_prompt": "x"}).status_code
        == 422
    )
    assert api.post("/conversations", json={"custom_prompt": too_long}).status_code == 422
    assert api.post("/conversations", json={"scenario_id": "nope"}).status_code == 404
    assert api.get("/conversations/999").status_code == 404
    assert api.post("/conversations/999/end").status_code == 404


def test_preset_scenario_opens_with_its_fixed_line_and_no_claude_call(build: Build) -> None:
    llm = ScriptedLlm()
    api, _ = build(llm)
    body = api.post("/conversations", json={"scenario_id": "travel", "accent": "en-GB"}).json()
    conv = body["conversation"]
    scenario = default_scenarios().get("travel")
    assert scenario is not None
    assert (conv["title"], conv["accent"], conv["scenario_id"]) == (
        scenario.title_it,
        "en-GB",
        "travel",
    )
    assert [(t["role"], t["text"]) for t in conv["turns"]] == [
        ("assistant", scenario.opening["en-GB"])
    ]
    assert conv["cost_usd"] == 0 and conv["summary"] is None and conv["ended_at"] is None
    assert conv["started_at"].endswith(("Z", "+00:00"))
    assert llm.stream_calls == [] and llm.parse_calls == []
    listed = api.get("/conversations").json()
    assert [(c["session_id"], c["user_turns"], c["mean_score"]) for c in listed] == [
        (conv["session_id"], 0, None)
    ]


def test_custom_scenario_asks_the_fast_model_for_the_opening(build: Build) -> None:
    llm = ScriptedLlm(replies=["*smiles* Good evening! How can I help you?"])
    api, ctx = build(llm)
    body = api.post(
        "/conversations", json={"custom_prompt": "  Ho perso il  passaporto in aeroporto "}
    ).json()
    conv = body["conversation"]

    assert conv["title"] == default_scenarios().custom.title_it and conv["scenario_id"] is None
    assert conv["custom_prompt"] == "Ho perso il passaporto in aeroporto"
    assert conv["turns"][0]["text"] == "smiles Good evening! How can I help you?"
    call = llm.stream_calls[0]
    assert (
        call["model"] == "claude-haiku-5-5"
        and call["effort"] == LLM_CFG.conversation_opening.effort
    )
    assert "Ho perso il passaporto in aeroporto" in call["system"]
    assert call["messages"] == [ChatMessage("user", OPENING_CUE)]
    with ctx.db.session() as s:
        calls = s.exec(select(LlmCall)).all()
    assert [(c.purpose, c.session_id) for c in calls] == [
        ("conversation_opening", conv["session_id"])
    ]
    assert conv["cost_usd"] > 0  # the opening is already on the session's bill

    failing = ScriptedLlm(replies=[LlmError("rate_limited")])
    api2, _ = build(failing)
    refused = api2.post("/conversations", json={"custom_prompt": "Al mercato"}).json()
    assert (refused["status"], refused["unavailable"]["reason"]) == ("unavailable", "rate_limited")


def test_spoken_turn_streams_the_reply_and_delivers_grounded_corrections(build: Build) -> None:
    llm = ScriptedLlm({ConversationTurnAnalysis: ANALYSIS}, replies=[REPLY])
    tts = FakeTTS()
    api, ctx = build(llm, tts=tts)
    sid = start(api)

    with connect(api, sid) as ws:
        assert ws.receive_json() == {"type": "ready", "session_id": sid}
        events = take_turn(ws, SPEECH)

    assert kinds(events)[0] == "transcript" and kinds(events)[-2:] == ["cost", "turn_done"]
    transcript = events[0]
    assert (transcript["text"], transcript["spoken"]) == ("I think so", True)
    assert transcript["fluency"]["word_count"] == 3

    # the partner's reply: text as it is generated, audio sentence by sentence, in order
    assert "".join(e["text"] for e in events if e["type"] == "reply_text_delta") == REPLY
    chunks = [e for e in events if e["type"] == "reply_audio_chunk"]
    assert [(c["seq"], c["text"]) for c in chunks] == [
        (0, "That sounds great to me."),
        (1, "What would you like to do next?"),
    ]
    assert all(base64.b64decode(c["audio_b64"])[:4] == b"RIFF" for c in chunks)
    assert chunks[0]["sample_rate"] == ctx.app_cfg.tts.sample_rate
    assert tts.spoken == ["That sounds great to me.", "What would you like to do next?"]
    done = one(events, "reply_done")
    assert done["text"] == REPLY
    assert kinds(events).index("reply_audio_chunk") < kinds(events).index("reply_done")

    # the local scorer's verdict, with the offline advice
    pron = one(events, "pronunciation")
    assert [w["word"] for w in pron["result"]["words"]] == ["I", "think", "so"]
    assert pron["result"]["words"][1]["color"] == "red"
    assert pron["focus"][0]["tip_id"] == "th-voiceless"

    # the correction drawer: only what the transcript and the scorer support
    analysis = one(events, "analysis_ready")["analysis"]
    assert [i["span"] for i in analysis["issues"]] == ["I think so"]
    assert [(p["word"], p["detected_ipa"]) for p in analysis["pronunciation_focus"]] == [
        ("think", "t")
    ]
    assert kinds(events).index("pronunciation") < kinds(events).index("analysis_ready")

    cost = one(events, "cost")
    assert cost["session_usd"] > 0 and cost["spend_warning"] is False
    assert events[-1] == {"type": "turn_done", "turn_id": transcript["turn_id"]}

    # the two Claude calls: fast model for the reply, coach model for the analysis
    reply_call, analysis_call = llm.stream_calls[0], llm.parse_calls[0]
    assert (reply_call["model"], analysis_call["model"]) == (
        "claude-haiku-5-5",
        "claude-sonnet-5-5",
    )
    assert reply_call["messages"][-1] == ChatMessage("user", "I think so")
    assert '"detected": "t"' in analysis_call["user"] and "I think so" in analysis_call["user"]
    opening = default_scenarios().get("small-talk")
    assert opening is not None and opening.opening["en-US"] in analysis_call["user"]

    # everything is stored: turns, the scored attempt with its recording, grammar, usage
    detail = api.get(f"/conversations/{sid}").json()
    assert [t["role"] for t in detail["turns"]] == ["assistant", "user", "assistant"]
    user_turn = detail["turns"][1]
    assert user_turn["attempt_id"] == pron["attempt_id"] and user_turn["color"] is not None
    assert user_turn["fluency"]["word_count"] == 3 and user_turn["analysis"] == analysis
    assert detail["turns"][2]["text"] == REPLY and detail["cost_usd"] == cost["session_usd"]
    with ctx.db.session() as s:
        attempt = s.exec(select(Attempt)).one()
        grammar = s.exec(select(GrammarIssueRow)).all()
        purposes = sorted(c.purpose for c in s.exec(select(LlmCall)).all())
    recordings = ctx.app_cfg.data_path(ctx.app_cfg.storage.recordings_dir)
    assert attempt.target_text is None and attempt.transcript == "I think so"
    assert attempt.audio_path and (recordings / attempt.audio_path).is_file()
    assert [(g.category, g.span) for g in grammar] == [("vocabulary", "I think so")]
    assert purposes == ["conversation_reply", "turn_analysis"]

    history = api.get("/attempts", params={"mode": "conversation"}).json()
    assert history["total"] == 1 and history["items"][0]["text"] == "I think so"
    assert history["items"][0]["session_title"] == opening.title_it
    weak = api.get("/analytics/weaknesses").json()
    assert weak["overview"]["conversation_turns"] == 1
    assert [(g["category"], g["count"]) for g in weak["grammar"]] == [("vocabulary", 1)]
    assert weak["fluency_trend"][0]["attempts"] == 1
    assert api.get("/conversations").json()[0]["user_turns"] == 1


def test_typed_turn_has_no_pronunciation_and_no_attempt(build: Build) -> None:
    llm = ScriptedLlm({ConversationTurnAnalysis: ANALYSIS}, replies=[REPLY])
    api, ctx = build(llm)
    sid = start(api)
    with connect(api, sid) as ws:
        ws.receive_json()
        events = take_turn(ws, "  Well,   I think so ")

    assert events[0]["text"] == "Well, I think so" and events[0]["spoken"] is False
    assert events[0]["fluency"] is None and "pronunciation" not in kinds(events)
    analysis = one(events, "analysis_ready")["analysis"]
    assert analysis["pronunciation_focus"] == []  # nothing was scored, nothing may be said
    with ctx.db.session() as s:
        assert s.exec(select(Attempt)).all() == []
        assert s.exec(select(GrammarIssueRow)).all() == []
    assert '"candidate_issues": []' in llm.parse_calls[0]["user"]


def test_bad_input_is_reported_without_ending_the_connection(build: Build) -> None:
    api, ctx = build(ScriptedLlm({ConversationTurnAnalysis: ANALYSIS}), asr=FakeAsr(""))
    sid = start(api)
    limits = ctx.app_cfg.conversation

    def code(events: list[dict[str, Any]]) -> str:
        assert kinds(events) == ["error", "turn_done"] and events[1]["turn_id"] is None
        assert events[0]["scope"] == "turn" and events[0]["message"]
        return events[0]["code"]

    with connect(api, sid) as ws:
        ws.receive_json()
        assert code(take_turn(ws, b"not a wav file")) == "audio_unreadable"
        assert code(take_turn(ws, encode_wav(tone(0.1), SR))) == "audio_too_short"
        assert code(take_turn(ws, encode_wav(tone(limits.max_seconds + 1), SR))) == "audio_too_long"
        assert code(take_turn(ws, encode_wav(tone(1.0, amplitude=0.0005), SR))) == "audio_too_quiet"
        assert code(take_turn(ws, SPEECH)) == "no_speech"  # the recogniser heard nothing
        assert code(take_turn(ws, "   ")) == "text_invalid"
        assert code(take_turn(ws, "x" * (limits.max_text_chars + 1))) == "text_invalid"

        ws.send_text("not json")
        assert ws.receive_json()["code"] == "bad_message"
        ws.send_json({"type": "dance"})
        assert ws.receive_json()["code"] == "bad_message"
        ws.send_json({"type": "ping"})
        assert ws.receive_json() == {"type": "pong"}

    assert [t.role for t in list_turns(ctx.db, sid)] == ["assistant"]  # nothing was saved


def test_speech_recogniser_still_loading(build: Build) -> None:
    api, _ = build(ScriptedLlm(), ready=("scorer", "tts"))
    sid = start(api)
    with connect(api, sid) as ws:
        ws.receive_json()
        events = take_turn(ws, SPEECH)
    assert (events[0]["type"], events[0]["code"]) == ("error", "asr_not_ready")


def test_socket_checks_token_origin_and_session(build: Build) -> None:
    api, _ = build(ScriptedLlm())
    sid = start(api)

    def refused(url: str, origin: str | None = None) -> int:
        headers = {"origin": origin} if origin else {}
        with pytest.raises(WebSocketDisconnect) as exc, api.websocket_connect(url, headers=headers):
            pass
        return exc.value.code

    assert refused(f"/conversations/{sid}?token=wrong") == 4401
    assert refused(f"/conversations/{sid}") == 4401
    assert refused(f"/conversations/{sid}?token={TOKEN}", origin="https://evil.example") == 4401
    assert refused(f"/conversations/999?token={TOKEN}") == 4404
    with api.websocket_connect(
        f"/conversations/{sid}?token={TOKEN}", headers={"origin": "http://localhost:1420"}
    ) as ws:
        assert ws.receive_json()["type"] == "ready"


def test_claude_failures_leave_the_turn_saved_and_say_why(build: Build) -> None:
    llm = ScriptedLlm(
        {ConversationTurnAnalysis: LlmError("offline")}, replies=[LlmError("offline"), REPLY]
    )
    api, ctx = build(llm)
    sid = start(api)
    with connect(api, sid) as ws:
        ws.receive_json()
        events = take_turn(ws, SPEECH)
        error = one(events, "error")
        assert (error["scope"], error["code"]) == ("reply", "offline") and error["message"]
        gone = one(events, "analysis_unavailable")
        assert gone["reason"] == "offline" and gone["message"]
        assert "pronunciation" in kinds(events)  # the local score does not need the network
        assert "reply_done" not in kinds(events) and "reply_audio_chunk" not in kinds(events)

        llm.parsed[ConversationTurnAnalysis] = ANALYSIS
        retry = take_turn(ws, "Sorry, I think so")
        assert one(retry, "reply_done")["text"] == REPLY

    assert [t.role for t in list_turns(ctx.db, sid)] == ["assistant", "user", "user", "assistant"]
    # the two unanswered turns reach the model as one user message
    assert llm.stream_calls[1]["messages"][-1] == ChatMessage(
        "user", "I think so\nSorry, I think so"
    )


def test_no_key_or_spend_limit_stops_the_turn_before_any_call(build: Build) -> None:
    llm = ScriptedLlm({ConversationTurnAnalysis: ANALYSIS})
    api, ctx = build(llm)
    sid = start(api)
    ctx.keys.delete()
    with connect(api, sid) as ws:
        ws.receive_json()
        events = take_turn(ws, "hello there")
    assert kinds(events) == ["error", "turn_done"]
    assert (events[0]["scope"], events[0]["code"]) == ("reply", "no_api_key")
    assert llm.stream_calls == [] and llm.parse_calls == []


def test_reply_is_text_only_while_the_voice_is_missing(build: Build) -> None:
    llm = ScriptedLlm({ConversationTurnAnalysis: ANALYSIS}, replies=[REPLY])
    api, _ = build(llm, ready=("asr", "scorer"))
    sid = start(api)
    with connect(api, sid) as ws:
        ws.receive_json()
        events = take_turn(ws, "hello there")
    warning = one(events, "error")  # said once, not once per sentence
    assert (warning["scope"], warning["code"]) == ("audio", "tts_not_ready")
    assert "reply_audio_chunk" not in kinds(events)
    assert one(events, "reply_done")["text"] == REPLY


def test_long_conversations_are_summarised_for_the_model(build: Build) -> None:
    llm = ScriptedLlm(
        {
            ConversationTurnAnalysis: ANALYSIS.model_copy(
                update={"issues": [], "pronunciation_focus": []}
            )
        },
        replies=[
            "Reply one is here.",
            "Reply two is here.",
            "NOTES: they talked about hobbies.",
            "Reply three.",
        ],
    )
    api, ctx = build(llm, conversation={"history_max_turns": 4, "history_keep_turns": 2})
    sid = start(api)
    with connect(api, sid) as ws:
        ws.receive_json()
        take_turn(ws, "first thing I say")
        take_turn(ws, "second thing I say")
        ws.send_json({"type": "ping"})  # answered only after the summary was written
        assert ws.receive_json() == {"type": "pong"}

        session = get_conversation(ctx.db, sid)
        assert session is not None
        assert session.history_summary == "NOTES: they talked about hobbies."
        assert session.history_summary_upto == 3  # opening, first turn and its reply are folded in
        notes_call = llm.stream_calls[2]
        assert notes_call["system"] == HISTORY_SUMMARY_SYSTEM_PROMPT
        assert "Learner: first thing I say" in notes_call["messages"][0].text

        take_turn(ws, "third thing I say")

    messages = llm.stream_calls[3]["messages"]
    assert messages[0].text.startswith(
        "(Earlier in this conversation: NOTES: they talked about hobbies.)"
    )
    assert "first thing I say" not in " ".join(m.text for m in messages)
    assert messages[-1] == ChatMessage("user", "third thing I say")
    # the stored conversation is complete: only what is sent to the model is shortened
    assert len(list_turns(ctx.db, sid)) == 7


def test_end_writes_the_wrap_up_once_and_closes_the_session(build: Build) -> None:
    llm = ScriptedLlm(
        {ConversationTurnAnalysis: ANALYSIS, SessionSummary: SUMMARY}, replies=[REPLY]
    )
    api, ctx = build(llm)
    sid = start(api)
    with connect(api, sid) as ws:
        ws.receive_json()
        take_turn(ws, SPEECH)
        take_turn(ws, SPEECH)

    ended = api.post(f"/conversations/{sid}/end").json()
    summary = ended["summary"]
    assert ended["ended_at"] is not None and summary["source"] == "claude"
    assert summary["overview_it"] == SUMMARY.overview_it and summary["unavailable"] is None
    assert [p["title_it"] for p in summary["points"]] == ["Il suono th", "Lessico", "Ritmo"]
    # "practise these sounds" comes from the scorer's numbers, never from Claude
    assert [(s["key"], s["count"], s["examples"]) for s in summary["practice_sounds"]] == [
        ("th-voiceless", 2, ["think"])
    ]
    call = next(c for c in llm.parse_calls if c["type"] is SessionSummary)
    assert '"learner_turns": 2' in call["user"] and "TH" in call["user"]

    calls_before = len(llm.parse_calls)
    assert api.post(f"/conversations/{sid}/end").json()["summary"] == summary  # same, no new call
    assert len(llm.parse_calls) == calls_before
    with ctx.db.session() as s:
        assert "session_summary" in [c.purpose for c in s.exec(select(LlmCall)).all()]

    with connect(api, sid) as ws:  # an ended session takes no more turns
        ws.receive_json()
        events = take_turn(ws, "one more thing")
    assert (events[0]["type"], events[0]["code"]) == ("error", "session_ended")


def test_end_without_claude_falls_back_to_the_numbers(build: Build) -> None:
    llm = ScriptedLlm({ConversationTurnAnalysis: ANALYSIS}, replies=[REPLY])
    api, ctx = build(llm)
    sid = start(api)
    with connect(api, sid) as ws:
        ws.receive_json()
        take_turn(ws, SPEECH)
        take_turn(ws, SPEECH)
    ctx.keys.delete()

    summary = api.post(f"/conversations/{sid}/end").json()["summary"]
    assert summary["source"] == "local" and summary["unavailable"]["reason"] == "no_api_key"
    assert "2 turni" in summary["overview_it"]
    titles = [p["title_it"] for p in summary["points"]]
    assert titles[0] == summary["practice_sounds"][0]["title_it"] and "Lessico" in titles

    empty_sid = start(api) if ctx.keys.get() else None
    assert empty_sid is None  # no key: a new conversation cannot start
    ctx.keys.set(KEY)
    quiet = api.post(f"/conversations/{start(api)}/end").json()["summary"]
    assert (quiet["source"], quiet["unavailable"], quiet["points"]) == ("local", None, [])
    assert SessionSummary not in [c["type"] for c in llm.parse_calls]  # nothing to summarise
