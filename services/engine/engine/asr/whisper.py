"""mlx-whisper ASR with forced English and word timestamps.

In the drill the transcript is NOT the basis of the pronunciation score (Whisper "corrects"
mispronounced words): it is only used to detect omitted/substituted words and for fluency.
"""

from __future__ import annotations

from typing import Any, cast

import numpy as np
from pydantic import BaseModel

from engine.core.audio import Wave
from engine.core.config import AsrConfig


class AsrWord(BaseModel):
    word: str
    start_ms: int
    end_ms: int
    probability: float


class Transcript(BaseModel):
    text: str
    words: list[AsrWord]


class WhisperASR:
    def __init__(self, cfg: AsrConfig) -> None:
        self.cfg = cfg

    def transcribe(self, wav: Wave) -> Transcript:
        import mlx_whisper  # pyright: ignore[reportMissingTypeStubs]

        result = cast(
            dict[str, Any],
            mlx_whisper.transcribe(  # pyright: ignore[reportUnknownMemberType]
                wav.astype(np.float32),
                path_or_hf_repo=self.cfg.model_id,
                language=self.cfg.language,
                word_timestamps=True,
                condition_on_previous_text=False,
                verbose=None,
            ),
        )
        words: list[AsrWord] = []
        for seg in cast(list[dict[str, Any]], result.get("segments", [])):
            for w in cast(list[dict[str, Any]], seg.get("words", [])):
                words.append(
                    AsrWord(
                        word=str(w["word"]).strip(),
                        start_ms=round(float(w["start"]) * 1000),
                        end_ms=round(float(w["end"]) * 1000),
                        probability=float(w.get("probability", 0.0)),
                    )
                )
        return Transcript(text=str(result.get("text", "")).strip(), words=words)

    def warmup(self) -> None:
        self.transcribe(np.zeros(16000, dtype=np.float32))
