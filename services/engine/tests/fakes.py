"""Fakes shared by the tests of the features built on Claude, the ASR, the TTS and the scorer.

Nothing here touches the network or loads a model.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from typing import Any

import numpy as np
from pydantic import BaseModel

from engine.asr.whisper import AsrWord, Transcript
from engine.core.app_config import Effort
from engine.core.audio import Wave
from engine.core.config import Accent, default_scoring_config
from engine.llm.client import ChatMessage, LlmError, LlmResult, TokenUsage
from engine.phonetics.g2p import WordPhones, tokenize_words
from engine.phonetics.results import ErrorType, PhonemeScore, SentenceScore, Timings, WordScore
from engine.phonetics.version import scorer_version

SR = 16000
KEY = "sk-ant-test-0000"
USAGE = TokenUsage(input_tokens=1000, output_tokens=200, cache_read_tokens=500)
VERSION = scorer_version(default_scoring_config())

# (expected, detected, score, error_type) of one phoneme
Phone = tuple[str | None, str | None, float, ErrorType]


def tone(seconds: float, amplitude: float = 0.5, sr: int = SR) -> Wave:
    t = np.arange(int(seconds * sr)) / sr
    return (amplitude * np.sin(2 * np.pi * 220 * t)).astype(np.float32)


def timed(text: str, start_ms: int = 100, word_ms: int = 250, gap_ms: int = 50) -> list[AsrWord]:
    """ASR words of ``text``, evenly spaced; a '|' in the text is a one-second pause."""
    out: list[AsrWord] = []
    cursor = start_ms
    for token in text.split():
        if token == "|":
            cursor += 1000
            continue
        out.append(AsrWord(word=token, start_ms=cursor, end_ms=cursor + word_ms, probability=0.9))
        cursor += word_ms + gap_ms
    return out


class FakeAsr:
    """Hears the scripted sentences, one per call (the last one repeats)."""

    def __init__(self, *heard: str) -> None:
        self._heard = list(heard)
        self.calls = 0

    def transcribe(self, wav: Wave) -> Transcript:
        self.calls += 1
        text = self._heard.pop(0) if len(self._heard) > 1 else self._heard[0]
        words = timed(text)
        return Transcript(text=" ".join(w.word for w in words), words=words)


class FakeTTS:
    def __init__(self) -> None:
        self.spoken: list[str] = []

    def synthesize(
        self, text: str, accent: Accent, voice: str | None, speed: float, sample_rate: int
    ) -> Wave:
        self.spoken.append(text)
        return tone(0.2, sr=sample_rate)


def phone(
    expected: str | None, detected: str | None, score: float, error: ErrorType = "none"
) -> Phone:
    return (expected, detected, score, error)


def word_score(idx: int, word: str, phones: Sequence[Phone], first_phoneme: int = 0) -> WordScore:
    cfg = default_scoring_config()
    scored = [s for _, _, s, _ in phones]
    # like the real scorer, the worst sound pulls the word down: mean blended with min
    score = (sum(scored) / len(scored) + min(scored)) / 2
    return WordScore(
        idx=idx,
        word=word,
        score=score,
        color=cfg.color(score),
        start_ms=idx * 300,
        end_ms=idx * 300 + 250,
        phonemes=[
            PhonemeScore(
                idx=first_phoneme + i,
                expected=e,
                detected=d,
                score=s,
                llr=None,
                error_type=err,
                start_ms=idx * 300 + i * 50,
                end_ms=idx * 300 + i * 50 + 50,
            )
            for i, (e, d, s, err) in enumerate(phones)
        ],
    )


def sentence_score(
    text: str, words: Sequence[WordScore], accent: Accent = "en-US"
) -> SentenceScore:
    cfg = default_scoring_config()
    overall = sum(w.score for w in words) / len(words) if words else 0.0
    return SentenceScore(
        text=text,
        accent=accent,
        overall_score=round(overall, 1),
        color=cfg.color(overall),
        words=list(words),
        free_decode=[],
        duration_ms=1000,
        scorer_version=VERSION,
        timings=Timings(preprocess_ms=0, g2p_ms=0, acoustic_ms=0, scoring_ms=0, total_ms=0),
    )


class LexiconScorer:
    """Scores every word from a table (word → phonemes); unknown words are a clean schwa."""

    def __init__(self, lexicon: Mapping[str, Sequence[Phone]] | None = None) -> None:
        self.lexicon: Mapping[str, Sequence[Phone]] = lexicon or {}
        self.calls: list[tuple[str, int]] = []  # (text, samples)

    def score(self, wav: Wave, text: str, accent: Accent) -> SentenceScore:
        self.calls.append((text, len(wav)))
        words: list[WordScore] = []
        offset = 0
        for i, w in enumerate(tokenize_words(text)):
            phones = self.lexicon.get(w.lower(), [phone("ə", "ə", 95.0)])
            words.append(word_score(i, w, phones, offset))
            offset += sum(1 for e, _, _, _ in phones if e is not None)
        return sentence_score(text, words, accent)


THINK: dict[str, Sequence[Phone]] = {
    "i": [phone("aɪ", "aɪ", 95.0)],
    "think": [
        phone("θ", "t", 10.0, "substitution"),
        phone("ɪ", "ɪ", 90.0),
        phone("ŋ", "ŋ", 90.0),
        phone("k", "k", 92.0),
    ],
    "so": [phone("s", "s", 92.0), phone("oʊ", "oʊ", 90.0)],
}


class FakeG2P:
    """Letters-to-sounds from a table; unknown words have no phonemes."""

    def __init__(self, table: dict[str, list[str]]) -> None:
        self.table = table

    def phonemize(self, text: str, accent: Accent) -> list[WordPhones]:
        return [WordPhones(w, list(self.table.get(w.lower(), []))) for w in tokenize_words(text)]


class ScriptedLlm:
    """Fake Claude: structured answers by output type, streamed replies from a list."""

    def __init__(
        self,
        parsed: dict[type[BaseModel], BaseModel | LlmError] | None = None,
        replies: Sequence[str | LlmError] = ("Sure thing. What would you like to do next?",),
        model: str = "claude-sonnet-5-5",
        fast_model: str = "claude-haiku-5-5",
    ) -> None:
        self.parsed = parsed or {}
        self.replies = list(replies)
        self.model = model
        self.fast_model = fast_model
        self.parse_calls: list[dict[str, Any]] = []
        self.stream_calls: list[dict[str, Any]] = []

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
        self.parse_calls.append(
            {"model": model, "system": system, "user": user, "type": output_type, "effort": effort}
        )
        reply = self.parsed.get(output_type)
        if reply is None:
            raise AssertionError(f"no scripted answer for {output_type.__name__}")
        if isinstance(reply, LlmError):
            raise reply
        return LlmResult(parsed=reply, model=self.model, usage=USAGE, latency_ms=900)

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
        self.stream_calls.append(
            {"model": model, "system": system, "messages": list(messages), "effort": effort}
        )
        reply = self.replies.pop(0) if len(self.replies) > 1 else self.replies[0]
        if isinstance(reply, LlmError):
            raise reply
        pieces = reply.split(" ")
        for i, piece in enumerate(pieces):
            on_delta(piece if i == len(pieces) - 1 else piece + " ")
        return LlmResult(parsed=reply, model=self.fast_model, usage=USAGE, latency_ms=300)

    def check_key(self) -> None:
        return None
