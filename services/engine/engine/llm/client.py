"""Thin wrapper over the Anthropic SDK: structured output and streamed text, with typed failures.

The API key comes from the Keychain and is passed explicitly; it is never logged.
"""

from __future__ import annotations

import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import TYPE_CHECKING, Any, Literal, Protocol, TypeVar

from pydantic import BaseModel

from engine.core.app_config import Effort, LlmConfig

if TYPE_CHECKING:
    import httpx2

T = TypeVar("T", bound=BaseModel)

FailureReason = Literal[
    "no_api_key", "offline", "auth_error", "rate_limited", "api_error", "refused", "spend_limit"
]


class LlmError(Exception):
    def __init__(self, reason: FailureReason, detail: str = "") -> None:
        super().__init__(f"{reason}: {detail}" if detail else reason)
        self.reason: FailureReason = reason


@dataclass(frozen=True)
class TokenUsage:
    input_tokens: int
    output_tokens: int
    cache_read_tokens: int = 0
    cache_write_tokens: int = 0


@dataclass(frozen=True)
class LlmResult[T]:
    parsed: T
    model: str  # the model that answered (differs from the requested one after a fallback)
    usage: TokenUsage
    latency_ms: int


@dataclass(frozen=True)
class ChatMessage:
    role: Literal["user", "assistant"]
    text: str


class StructuredLlm(Protocol):
    def parse(
        self,
        *,
        model: str,
        system: str,
        user: str,
        output_type: type[T],
        max_tokens: int,
        effort: Effort,
    ) -> LlmResult[T]: ...

    def stream_text(
        self,
        *,
        model: str,
        system: str,
        messages: Sequence[ChatMessage],
        max_tokens: int,
        effort: Effort,
        on_delta: Callable[[str], None],
    ) -> LlmResult[str]:
        """Plain-text reply; ``on_delta`` receives each piece as it arrives (blocking call)."""
        ...

    def check_key(self) -> None:
        """Raise LlmError if the key cannot reach the API."""
        ...


LlmFactory = Callable[[str], StructuredLlm]


def _map_error(exc: Exception) -> LlmError:
    import anthropic

    # Most specific first: the SDK's status errors subclass APIStatusError.
    if isinstance(exc, anthropic.AuthenticationError | anthropic.PermissionDeniedError):
        return LlmError("auth_error", type(exc).__name__)
    if isinstance(exc, anthropic.RateLimitError):
        return LlmError("rate_limited", type(exc).__name__)
    if isinstance(exc, anthropic.APIConnectionError):  # includes timeouts
        return LlmError("offline", type(exc).__name__)
    if isinstance(exc, anthropic.APIStatusError):
        return LlmError("api_error", f"HTTP {exc.status_code}")
    return LlmError("api_error", type(exc).__name__)


class AnthropicLlm:
    def __init__(
        self, api_key: str, cfg: LlmConfig, http_client: httpx2.Client | None = None
    ) -> None:
        import anthropic  # ~1 s to import: loaded on first use, not at engine startup

        self._cfg = cfg
        self._api_error = anthropic.APIError  # SDK errors only: programming errors propagate
        self._client = anthropic.Anthropic(
            api_key=api_key,
            max_retries=cfg.max_retries,
            timeout=cfg.timeout_seconds,
            http_client=http_client,  # tests inject a mock transport
        )

    def parse(
        self,
        *,
        model: str,
        system: str,
        user: str,
        output_type: type[T],
        max_tokens: int,
        effort: Effort,
    ) -> LlmResult[T]:
        use_fallback = model in self._cfg.fallback_models
        t0 = time.perf_counter()
        try:
            resp = self._client.beta.messages.parse(
                model=model,
                max_tokens=max_tokens,
                # Stable prefix first, so repeated calls can hit the prompt cache (PRD §4.4).
                system=[{"type": "text", "text": system, "cache_control": {"type": "ephemeral"}}],
                messages=[{"role": "user", "content": user}],
                output_format=output_type,
                output_config={"effort": effort},
                **(
                    {"betas": [self._cfg.fallback_beta], "fallbacks": "default"}
                    if use_fallback
                    else {}
                ),
            )
        except self._api_error as exc:
            raise _map_error(exc) from exc
        latency_ms = round((time.perf_counter() - t0) * 1000)

        if resp.stop_reason == "refusal":
            raise LlmError("refused", str(resp.stop_details or ""))
        parsed = resp.parsed_output
        if parsed is None:  # e.g. stop_reason == "max_tokens" before the JSON was complete
            raise LlmError("api_error", f"no structured output (stop_reason={resp.stop_reason})")
        u = resp.usage
        return LlmResult(
            parsed=parsed,
            model=resp.model,
            usage=TokenUsage(
                input_tokens=u.input_tokens,
                output_tokens=u.output_tokens,
                cache_read_tokens=u.cache_read_input_tokens or 0,
                cache_write_tokens=u.cache_creation_input_tokens or 0,
            ),
            latency_ms=latency_ms,
        )

    def stream_text(
        self,
        *,
        model: str,
        system: str,
        messages: Sequence[ChatMessage],
        max_tokens: int,
        effort: Effort,
        on_delta: Callable[[str], None],
    ) -> LlmResult[str]:
        # No `thinking` field and no sampling parameters: the current models reject some of their
        # values, and `effort` alone keeps the reply fast. No server-side refusal fallback here:
        # text already spoken could not be taken back, so a refusal is reported and can be retried.
        t0 = time.perf_counter()
        system_blocks: Any = [
            {"type": "text", "text": system, "cache_control": {"type": "ephemeral"}}
        ]
        turns: Any = [{"role": m.role, "content": m.text} for m in messages]
        try:
            with self._client.messages.stream(
                model=model,
                max_tokens=max_tokens,
                system=system_blocks,
                messages=turns,
                output_config={"effort": effort},
            ) as stream:
                for piece in stream.text_stream:
                    on_delta(piece)
                final = stream.get_final_message()
        except self._api_error as exc:
            raise _map_error(exc) from exc
        latency_ms = round((time.perf_counter() - t0) * 1000)

        if final.stop_reason == "refusal":
            raise LlmError("refused", str(final.stop_details or ""))
        text = "".join(b.text for b in final.content if b.type == "text").strip()
        if not text:
            raise LlmError("api_error", f"empty reply (stop_reason={final.stop_reason})")
        u = final.usage
        return LlmResult(
            parsed=text,
            model=final.model,
            usage=TokenUsage(
                input_tokens=u.input_tokens,
                output_tokens=u.output_tokens,
                cache_read_tokens=u.cache_read_input_tokens or 0,
                cache_write_tokens=u.cache_creation_input_tokens or 0,
            ),
            latency_ms=latency_ms,
        )

    def check_key(self) -> None:
        try:
            self._client.models.list(limit=1)
        except self._api_error as exc:
            raise _map_error(exc) from exc


def anthropic_factory(cfg: LlmConfig) -> LlmFactory:
    return lambda api_key: AnthropicLlm(api_key, cfg)
