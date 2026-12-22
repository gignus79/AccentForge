"""AnthropicLlm.stream_text on a mock HTTP transport (no network)."""

from __future__ import annotations

import json
from collections.abc import Callable
from typing import Any

import httpx2
import pytest

from engine.core.app_config import default_app_config
from engine.llm.client import AnthropicLlm, ChatMessage, LlmError, TokenUsage

KEY = "sk-ant-test-0000"


def _sse(events: list[dict[str, Any]]) -> bytes:
    return "".join(f"event: {e['type']}\ndata: {json.dumps(e)}\n\n" for e in events).encode()


def _stream(pieces: list[str], stop_reason: str = "end_turn") -> bytes:
    start = {
        "type": "message_start",
        "message": {
            "id": "msg_test",
            "type": "message",
            "role": "assistant",
            "model": "claude-haiku-5-5",
            "content": [],
            "stop_reason": None,
            "stop_sequence": None,
            "usage": {
                "input_tokens": 11,
                "output_tokens": 1,
                "cache_read_input_tokens": 3,
                "cache_creation_input_tokens": 2,
            },
        },
    }
    block: list[dict[str, Any]] = []
    if pieces:
        block = [
            {
                "type": "content_block_start",
                "index": 0,
                "content_block": {"type": "text", "text": ""},
            },
            *[
                {
                    "type": "content_block_delta",
                    "index": 0,
                    "delta": {"type": "text_delta", "text": p},
                }
                for p in pieces
            ],
            {"type": "content_block_stop", "index": 0},
        ]
    end = [
        {
            "type": "message_delta",
            "delta": {"stop_reason": stop_reason, "stop_sequence": None},
            "usage": {"output_tokens": 7},
        },
        {"type": "message_stop"},
    ]
    return _sse([start, *block, *end])


def _llm(handler: Callable[[httpx2.Request], httpx2.Response]) -> AnthropicLlm:
    cfg = default_app_config().llm.model_copy(update={"max_retries": 0})
    return AnthropicLlm(
        KEY, cfg, http_client=httpx2.Client(transport=httpx2.MockTransport(handler))
    )


def _events(body: bytes) -> Callable[[httpx2.Request], httpx2.Response]:
    return lambda _req: httpx2.Response(
        200, headers={"content-type": "text/event-stream"}, content=body
    )


def _say(llm: AnthropicLlm, deltas: list[str]) -> Any:
    return llm.stream_text(
        model="claude-haiku-5-5",
        system="You are Sarah.",
        messages=[
            ChatMessage("user", "(begin)"),
            ChatMessage("assistant", "Hi!"),
            ChatMessage("user", "Hello"),
        ],
        max_tokens=300,
        effort="low",
        on_delta=deltas.append,
    )


def test_stream_delivers_deltas_and_the_final_text_with_usage() -> None:
    seen: list[httpx2.Request] = []

    def handler(req: httpx2.Request) -> httpx2.Response:
        seen.append(req)
        return _events(_stream(["Nice to ", "meet you. ", "What do you do?"]))(req)

    deltas: list[str] = []
    res = _say(_llm(handler), deltas)

    assert deltas == ["Nice to ", "meet you. ", "What do you do?"]
    assert res.parsed == "Nice to meet you. What do you do?" and res.model == "claude-haiku-5-5"
    assert res.usage == TokenUsage(11, 7, cache_read_tokens=3, cache_write_tokens=2)

    body = json.loads(seen[0].content)
    assert body["stream"] is True and body["model"] == "claude-haiku-5-5"
    assert body["output_config"] == {"effort": "low"}
    assert body["system"] == [
        {"type": "text", "text": "You are Sarah.", "cache_control": {"type": "ephemeral"}}
    ]
    assert [m["role"] for m in body["messages"]] == ["user", "assistant", "user"]
    # nothing the current models reject, and no server-side fallback on spoken replies
    for absent in ("thinking", "temperature", "top_p", "top_k", "fallbacks"):
        assert absent not in body
    assert seen[0].headers["authorization"] == f"Bearer {KEY}"


def _status(code: int) -> Callable[[httpx2.Request], httpx2.Response]:
    return lambda _req: httpx2.Response(
        code, json={"type": "error", "error": {"type": "x", "message": "x"}}
    )


def _offline(req: httpx2.Request) -> httpx2.Response:
    raise httpx2.ConnectError("no route to host", request=req)


@pytest.mark.parametrize(
    ("handler", "reason"),
    [
        (_status(401), "auth_error"),
        (_status(429), "rate_limited"),
        (_status(529), "api_error"),
        (_offline, "offline"),
        (_events(_stream([], stop_reason="refusal")), "refused"),
        (_events(_stream([], stop_reason="max_tokens")), "api_error"),
        (_events(_stream(["  "])), "api_error"),
    ],
)
def test_stream_failures_are_typed_and_never_leak_the_key(
    handler: Callable[[httpx2.Request], httpx2.Response], reason: str
) -> None:
    with pytest.raises(LlmError) as exc:
        _say(_llm(handler), [])
    assert exc.value.reason == reason
    assert KEY not in str(exc.value)
