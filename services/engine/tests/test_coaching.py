"""Claude coaching: grounding in the scorer data, fallbacks, accounting, spend limit.

No test reaches the network: the Anthropic client runs on a mock HTTP transport, the routes on a
fake client.
"""

from __future__ import annotations

import json
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import httpx2
import pytest
from fastapi.testclient import TestClient
from pydantic import BaseModel
from sqlmodel import select

from engine.api.app import create_app
from engine.api.context import EngineContext
from engine.core.app_config import Effort, default_app_config
from engine.core.config import default_scoring_config
from engine.db.attempts_repo import ensure_drill_session, load_attempt, save_attempt
from engine.db.models import LlmCall
from engine.db.usage_repo import month_start, record_llm_call
from engine.llm.client import AnthropicLlm, LlmError, LlmResult, TokenUsage
from engine.llm.coaching import candidate_issues, sanitize, system_prompt, user_prompt
from engine.llm.pricing import cost_usd
from engine.llm.schemas import DrillFeedback, PhonemeIssue
from engine.phonetics.results import PhonemeScore, SentenceScore, Timings, WordScore
from tests.conftest import TOKEN, make_ctx

KEY = "sk-ant-test-0000"


def _ph(idx: int, exp: str | None, det: str | None, score: float, err: str) -> PhonemeScore:
    return PhonemeScore(
        idx=idx,
        expected=exp,
        detected=det,
        score=score,
        llr=None,
        error_type=err,  # pyright: ignore[reportArgumentType]
        start_ms=None,
        end_ms=None,
    )


def _word(idx: int, word: str, score: float, phonemes: list[PhonemeScore]) -> WordScore:
    color = default_scoring_config().color(score)
    return WordScore(
        idx=idx, word=word, score=score, color=color, start_ms=0, end_ms=1, phonemes=phonemes
    )


def think_result() -> SentenceScore:
    """'I think so': 'think' is red (θ → t), the rest is clean."""
    words = [
        _word(0, "I", 95.0, [_ph(0, "aɪ", "aɪ", 95.0, "none")]),
        _word(
            1,
            "think",
            30.0,
            [
                _ph(0, "θ", "t", 10.0, "substitution"),
                _ph(1, "ɪ", "i", 50.0, "substitution"),
                _ph(2, "ŋ", "ŋ", 90.0, "none"),
                _ph(3, "k", "k", 92.0, "none"),
            ],
        ),
        _word(2, "so", 92.0, [_ph(0, "s", "s", 92.0, "none"), _ph(1, "oʊ", "oʊ", 90.0, "none")]),
    ]
    return SentenceScore(
        text="I think so",
        accent="en-US",
        overall_score=62.0,
        color="yellow",
        words=words,
        free_decode=[],
        duration_ms=1000,
        scorer_version="test",
        timings=Timings(preprocess_ms=0, g2p_ms=0, acoustic_ms=0, scoring_ms=0, total_ms=0),
    )


def add_attempt(ctx: EngineContext, res: SentenceScore | None = None) -> int:
    res = res or think_result()
    sid = ensure_drill_session(ctx.db, None, "en-US")
    return save_attempt(ctx.db, sid, res.text, None, res)


GOOD = DrillFeedback(
    summary_it="Buon ritmo, ma il suono th di think è diventato una t.",
    top_issues=[
        PhonemeIssue(
            word="think",
            expected_ipa="θ",
            detected_ipa="t",
            tip_it="Metti la punta della lingua tra i denti e soffia, senza toccare il palato.",
        )
    ],
    next_attempt_tip_it="Rallenta su think e tieni la lingua tra i denti.",
)


class FakeLlm:
    def __init__(self, reply: DrillFeedback | LlmError = GOOD, model: str = "claude-sonnet-5-5"):
        self.reply = reply
        self.model = model
        self.calls: list[dict[str, Any]] = []
        self.key_error: LlmError | None = None

    def parse(
        self,
        *,
        model: str,
        system: str,
        user: str,
        output_type: type[Any],
        max_tokens: int,
        effort: Effort,
    ) -> LlmResult[Any]:
        self.calls.append({"model": model, "system": system, "user": user, "effort": effort})
        if isinstance(self.reply, LlmError):
            raise self.reply
        return LlmResult(
            parsed=self.reply,
            model=self.model,
            usage=TokenUsage(input_tokens=1000, output_tokens=200, cache_read_tokens=500),
            latency_ms=1234,
        )

    def stream_text(self, **_kwargs: Any) -> LlmResult[str]:
        raise AssertionError("the drill never streams text")

    def check_key(self) -> None:
        if self.key_error is not None:
            raise self.key_error


@pytest.fixture
def fake() -> FakeLlm:
    return FakeLlm()


@pytest.fixture
def make_api(
    tmp_path: Path, fake: FakeLlm
) -> Iterator[Callable[[str | None], tuple[TestClient, EngineContext]]]:
    clients: list[TestClient] = []

    def build(api_key: str | None = KEY) -> tuple[TestClient, EngineContext]:
        ctx = make_ctx(tmp_path, api_key=api_key, llm=lambda _key: fake)
        c = TestClient(create_app(ctx), headers={ctx.app_cfg.server.token_header: TOKEN})
        c.__enter__()
        clients.append(c)
        return c, ctx

    yield build
    for c in clients:
        c.__exit__(None, None, None)


# --- grounding ------------------------------------------------------------------------------


def test_candidates_are_the_weak_phonemes_of_non_green_words(tmp_path: Path) -> None:
    ctx = make_ctx(tmp_path)
    stored = load_attempt(ctx.db, add_attempt(ctx))
    assert stored is not None
    cands = candidate_issues(stored, ctx.scoring_cfg, limit=8)
    assert [(c.word, c.expected, c.detected) for c in cands] == [
        ("think", "θ", "t"),
        ("think", "ɪ", "i"),
    ]
    assert candidate_issues(stored, ctx.scoring_cfg, limit=1)[0].expected == "θ"

    data = json.loads(user_prompt(stored, ctx.scoring_cfg, cands, 55.0).split("\n", 1)[1])
    assert data["previous_overall_score"] == 55.0
    assert [c["expected"] for c in data["candidate_issues"]] == ["θ", "ɪ"]
    assert "Italian" in system_prompt("en-US", "it")
    assert "Southern British" in system_prompt("en-GB", "en")


def test_sanitize_drops_invented_issues_and_trusts_the_scorer(tmp_path: Path) -> None:
    ctx = make_ctx(tmp_path)
    stored = load_attempt(ctx.db, add_attempt(ctx))
    assert stored is not None
    cands = candidate_issues(stored, ctx.scoring_cfg, limit=8)
    cfg = default_app_config().llm.drill_feedback
    raw = DrillFeedback(
        summary_it="Riassunto.",
        top_issues=[
            PhonemeIssue(word="so", expected_ipa="s", detected_ipa="z", tip_it="Inventato."),
            PhonemeIssue(word="Think,", expected_ipa="ð", detected_ipa="d", tip_it="Lingua."),
            PhonemeIssue(word="think", expected_ipa="θ", detected_ipa="t", tip_it="Duplicato."),
            PhonemeIssue(
                word="think", expected_ipa="ɪ", detected_ipa="i", tip_it=" ".join(["x"] * 60)
            ),
        ],
        next_attempt_tip_it="Prossimo.",
    )
    out = sanitize(raw, cands, cfg)
    # 'so' is clean in the data: dropped. The misquoted ð becomes the scorer's θ → t.
    assert [(i.word, i.expected_ipa, i.detected_ipa) for i in out.top_issues] == [
        ("think", "θ", "t"),
        ("think", "ɪ", "i"),
    ]
    assert len(out.top_issues[1].tip_it.split()) == cfg.max_tip_words
    assert sanitize(raw, [], cfg).top_issues == []  # clean attempt: no issues at all


def test_cost_uses_the_price_table() -> None:
    cfg = default_app_config().llm
    sonnet = cfg.price("claude-sonnet-5-5")
    assert cost_usd(sonnet, 1_000_000, 0, 0, 0) == pytest.approx(sonnet.input)
    assert cost_usd(sonnet, 1000, 200, 500, 0) == pytest.approx(
        (1000 * sonnet.input + 200 * sonnet.output + 500 * sonnet.cache_read) / 1e6
    )
    assert cfg.price("claude-unknown") == cfg.unknown_model_price


# --- GET /drill/attempts/{id}/feedback ----------------------------------------------------------


def test_feedback_is_generated_recorded_and_cached(make_api: Any, fake: FakeLlm) -> None:
    api, ctx = make_api()
    aid = add_attempt(ctx)
    r = api.get(f"/drill/attempts/{aid}/feedback")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["status"] == "ok"
    assert body["feedback"]["top_issues"][0]["expected_ipa"] == "θ"
    assert len(fake.calls) == 1
    assert fake.calls[0]["model"] == "claude-sonnet-5-5"  # the user's coach_model
    assert '"θ"' in fake.calls[0]["user"]

    with ctx.db.session() as s:
        calls = s.exec(select(LlmCall)).all()
    assert [(c.purpose, c.model, c.input_tokens, c.cache_read_tokens) for c in calls] == [
        ("drill_feedback", "claude-sonnet-5-5", 1000, 500)
    ]

    again = api.get(f"/drill/attempts/{aid}/feedback").json()
    assert again["feedback"] == body["feedback"]
    assert len(fake.calls) == 1  # paid once


def test_feedback_without_key_degrades_cleanly(make_api: Any, fake: FakeLlm) -> None:
    api, ctx = make_api(None)
    body = api.get(f"/drill/attempts/{add_attempt(ctx)}/feedback").json()
    assert body["status"] == "unavailable"
    assert body["reason"] == "no_api_key"
    assert "Impostazioni" in body["message"]
    assert fake.calls == []


@pytest.mark.parametrize("reason", ["offline", "auth_error", "rate_limited", "refused"])
def test_feedback_errors_are_not_cached(make_api: Any, fake: FakeLlm, reason: str) -> None:
    api, ctx = make_api()
    aid = add_attempt(ctx)
    fake.reply = LlmError(reason)  # pyright: ignore[reportArgumentType]
    body = api.get(f"/drill/attempts/{aid}/feedback").json()
    assert (body["status"], body["reason"]) == ("unavailable", reason)
    assert body["message"]

    fake.reply = GOOD  # back online: the next request succeeds
    assert api.get(f"/drill/attempts/{aid}/feedback").json()["status"] == "ok"


def test_spend_limit_warns_then_blocks(make_api: Any, fake: FakeLlm) -> None:
    api, ctx = make_api()
    assert api.put("/settings", json={"monthly_spend_limit_usd": 1.0}).status_code == 200
    # $0.85 already spent this month: above the 80% warning, below the limit
    sonnet = ctx.app_cfg.llm.price("claude-sonnet-5-5")
    record_llm_call(
        ctx.db,
        session_id=None,
        purpose="test",
        model="claude-sonnet-5-5",
        usage=TokenUsage(input_tokens=round(0.85e6 / sonnet.input), output_tokens=0),
        latency_ms=1,
    )
    body = api.get(f"/drill/attempts/{add_attempt(ctx)}/feedback").json()
    assert (body["status"], body["spend_warning"]) == ("ok", True)
    usage = api.get("/usage").json()
    assert usage["warning"] and not usage["blocked"]

    record_llm_call(
        ctx.db,
        session_id=None,
        purpose="test",
        model="claude-sonnet-5-5",
        usage=TokenUsage(input_tokens=round(0.2e6 / sonnet.input), output_tokens=0),
        latency_ms=1,
    )
    body = api.get(f"/drill/attempts/{add_attempt(ctx)}/feedback").json()
    assert (body["status"], body["reason"]) == ("unavailable", "spend_limit")
    assert len(fake.calls) == 1
    assert api.get("/usage").json()["blocked"]


def test_feedback_unknown_attempt_is_404(make_api: Any) -> None:
    api, _ = make_api()
    assert api.get("/drill/attempts/999/feedback").status_code == 404


def test_month_start_is_local_midnight_of_day_one() -> None:
    start = month_start().astimezone()
    assert (start.day, start.hour, start.minute) == (1, 0, 0)


# --- POST /settings/api-key/test ----------------------------------------------------------------


def test_api_key_test(make_api: Any, fake: FakeLlm) -> None:
    api, ctx = make_api(None)
    r = api.post("/settings/api-key/test").json()
    assert (r["ok"], r["reason"]) == (False, "no_api_key")

    ctx.keys.set(KEY)
    assert api.post("/settings/api-key/test").json() == {
        "ok": True,
        "reason": None,
        "message": None,
    }
    fake.key_error = LlmError("auth_error")
    r = api.post("/settings/api-key/test").json()
    assert (r["ok"], r["reason"]) == (False, "auth_error")
    assert KEY not in json.dumps(r)


# --- AnthropicLlm on a mock transport -----------------------------------------------------------


class _Out(BaseModel):
    answer: str


def _message(
    text: str, stop_reason: str = "end_turn", model: str = "claude-sonnet-5-5"
) -> dict[str, Any]:
    return {
        "id": "msg_test",
        "type": "message",
        "role": "assistant",
        "model": model,
        "content": [{"type": "text", "text": text}] if text else [],
        "stop_reason": stop_reason,
        "stop_sequence": None,
        "usage": {
            "input_tokens": 11,
            "output_tokens": 7,
            "cache_read_input_tokens": 3,
            "cache_creation_input_tokens": 2,
        },
    }


def _llm(handler: Callable[[httpx2.Request], httpx2.Response]) -> AnthropicLlm:
    cfg = default_app_config().llm.model_copy(update={"max_retries": 0})
    return AnthropicLlm(
        KEY, cfg, http_client=httpx2.Client(transport=httpx2.MockTransport(handler))
    )


def _call(llm: AnthropicLlm, model: str = "claude-sonnet-5-5") -> LlmResult[_Out]:
    return llm.parse(
        model=model, system="S", user="U", output_type=_Out, max_tokens=100, effort="medium"
    )


def test_anthropic_request_shape_and_result() -> None:
    seen: list[httpx2.Request] = []

    def handler(req: httpx2.Request) -> httpx2.Response:
        seen.append(req)
        return httpx2.Response(200, json=_message('{"answer": "ok"}'))

    res = _call(_llm(handler))
    assert res.parsed == _Out(answer="ok")
    assert res.usage == TokenUsage(11, 7, cache_read_tokens=3, cache_write_tokens=2)

    req = seen[0]
    body = json.loads(req.content)
    assert req.headers["authorization"] == f"Bearer {KEY}"  # SDK 2.x sends API keys as Bearer
    assert "server-side-fallback-2026-07-01" in req.headers["anthropic-beta"]
    assert body["fallbacks"] == "default"
    assert body["output_config"]["effort"] == "medium"
    assert body["output_config"]["format"]["type"] == "json_schema"
    assert body["system"][0]["cache_control"] == {"type": "ephemeral"}


def test_anthropic_haiku_gets_no_fallback() -> None:
    seen: list[httpx2.Request] = []

    def handler(req: httpx2.Request) -> httpx2.Response:
        seen.append(req)
        return httpx2.Response(200, json=_message('{"answer": "ok"}', model="claude-haiku-5-5"))

    _call(_llm(handler), model="claude-haiku-5-5")
    assert "fallbacks" not in json.loads(seen[0].content)


def _error(status: int) -> Callable[[httpx2.Request], httpx2.Response]:
    return lambda _req: httpx2.Response(
        status, json={"type": "error", "error": {"type": "x", "message": "x"}}
    )


def _offline(req: httpx2.Request) -> httpx2.Response:
    raise httpx2.ConnectError("no route to host", request=req)


@pytest.mark.parametrize(
    ("handler", "reason"),
    [
        (_error(401), "auth_error"),
        (_error(403), "auth_error"),
        (_error(429), "rate_limited"),
        (_error(529), "api_error"),
        (_offline, "offline"),
        (lambda _r: httpx2.Response(200, json=_message("", stop_reason="refusal")), "refused"),
        (lambda _r: httpx2.Response(200, json=_message("", stop_reason="max_tokens")), "api_error"),
    ],
)
def test_anthropic_failures_are_typed(
    handler: Callable[[httpx2.Request], httpx2.Response], reason: str
) -> None:
    with pytest.raises(LlmError) as exc:
        _call(_llm(handler))
    assert exc.value.reason == reason
    assert KEY not in str(exc.value)
