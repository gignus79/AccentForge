"""Kokoro-82M TTS. Native speed parameter (no time-stretch). Output resampled to engine rate."""

from __future__ import annotations

from typing import Any, cast

import numpy as np

from engine.core.audio import Wave, resample
from engine.core.config import Accent

KOKORO_REPO = "hexgrad/Kokoro-82M"
KOKORO_SAMPLE_RATE = 24000
_LANG_CODE: dict[Accent, str] = {"en-US": "a", "en-GB": "b"}
DEFAULT_VOICES: dict[Accent, str] = {"en-US": "af_heart", "en-GB": "bf_emma"}

# Placeholders usable in phoneme edits (Kokoro/misaki symbols differ per accent).
_PLACEHOLDERS: dict[Accent, dict[str, list[str]]] = {
    "en-US": {"TRAP": ["æ"], "FLEECE": ["i"], "SCHWA": ["ə", "ᵊ"]},
    "en-GB": {"TRAP": ["a"], "FLEECE": ["iː"], "SCHWA": ["ə", "ᵊ"]},
}


class PhonemeEditError(ValueError):
    pass


def apply_edit(phonemes: str, from_: str, to: str, accent: Accent) -> str:
    """Replace the first occurrence of ``from_`` (or one of its placeholder expansions)."""
    sources = _PLACEHOLDERS[accent].get(from_, [from_])
    target = _PLACEHOLDERS[accent].get(to, [to])[0]
    positions = [(phonemes.find(src), src) for src in sources if src in phonemes]
    if not positions:
        raise PhonemeEditError(f"{from_!r} not found in {phonemes!r}")
    pos, src = min(positions)
    return phonemes[:pos] + target + phonemes[pos + len(src) :]


class KokoroTTS:
    def __init__(self) -> None:
        self._pipelines: dict[Accent, Any] = {}

    def _pipeline(self, accent: Accent) -> Any:
        if accent not in self._pipelines:
            from kokoro import KPipeline  # pyright: ignore[reportMissingTypeStubs]

            self._pipelines[accent] = KPipeline(lang_code=_LANG_CODE[accent], repo_id=KOKORO_REPO)
        return self._pipelines[accent]

    def synthesize(
        self,
        text: str,
        accent: Accent,
        voice: str | None = None,
        speed: float = 1.0,
        sample_rate: int = 16000,
    ) -> Wave:
        pipe = self._pipeline(accent)
        chunks: list[Wave] = []
        for _gs, _ps, audio in pipe(text, voice=voice or DEFAULT_VOICES[accent], speed=speed):
            if audio is not None:
                chunks.append(cast(Wave, np.asarray(audio, dtype=np.float32)))
        return self._finish(chunks, sample_rate)

    def synthesize_with_edits(
        self,
        text: str,
        edits: list[tuple[str, str, str]],
        accent: Accent,
        voice: str | None = None,
        speed: float = 1.0,
        sample_rate: int = 16000,
    ) -> tuple[Wave, str]:
        """Synthesize ``text`` with phoneme substitutions on given words (synthetic errors).

        ``edits`` are (word, from, to) applied in order to successive matching words.
        Returns the audio and the edited phoneme string.
        """
        pipe = self._pipeline(accent)
        _, tokens = pipe.g2p(text)
        used: set[int] = set()
        for word, from_, to in edits:
            idx = next(
                (
                    i
                    for i, t in enumerate(tokens)
                    if i not in used and str(t.text).lower() == word.lower() and t.phonemes
                ),
                None,
            )
            if idx is None:
                raise PhonemeEditError(f"word {word!r} not found in {text!r}")
            used.add(idx)
            tokens[idx].phonemes = apply_edit(str(tokens[idx].phonemes), from_, to, accent)
        ps = str(pipe.tokens_to_ps(tokens))
        chunks: list[Wave] = []
        for result in pipe.generate_from_tokens(
            ps, voice=voice or DEFAULT_VOICES[accent], speed=speed
        ):
            if result.audio is not None:
                chunks.append(cast(Wave, np.asarray(result.audio, dtype=np.float32)))
        return self._finish(chunks, sample_rate), ps

    @staticmethod
    def _finish(chunks: list[Wave], sample_rate: int) -> Wave:
        wav = np.concatenate(chunks) if chunks else np.zeros(0, dtype=np.float32)
        return resample(wav, KOKORO_SAMPLE_RATE, sample_rate)
