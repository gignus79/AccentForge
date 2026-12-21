"""Concrete loaders and download checks for the engine's ML components.

ML packages are imported lazily inside the loaders: importing this module stays cheap.
"""

from __future__ import annotations

from collections.abc import Callable

import numpy as np

from engine.core.app_config import Component
from engine.core.config import ScoringConfig
from engine.tts.kokoro_tts import KOKORO_REPO


def repo_ids(cfg: ScoringConfig) -> dict[Component, str]:
    return {"scorer": cfg.acoustic.model_id, "tts": KOKORO_REPO, "asr": cfg.asr.model_id}


def hf_is_cached(repo_id: str) -> bool:
    from huggingface_hub import snapshot_download  # pyright: ignore[reportUnknownVariableType]

    try:
        snapshot_download(repo_id, local_files_only=True)
    except Exception:
        return False
    return True


def make_is_downloaded(cfg: ScoringConfig) -> Callable[[Component], bool]:
    ids = repo_ids(cfg)
    cache: dict[Component, bool] = {}

    def check(name: Component) -> bool:
        # positive results are stable for the process lifetime; negatives are re-checked
        if not cache.get(name):
            cache[name] = hf_is_cached(ids[name])
        return cache[name]

    return check


def make_loaders(cfg: ScoringConfig) -> dict[Component, Callable[[], object]]:
    def load_scorer() -> object:
        from engine.phonetics.factory import build_scorer

        return build_scorer(cfg, warmup=True)

    def load_tts() -> object:
        from engine.tts.kokoro_tts import KokoroTTS

        tts = KokoroTTS()
        for accent in ("en-US", "en-GB"):  # one pipeline per accent: warm both
            tts.synthesize("Hi.", accent, sample_rate=cfg.acoustic.sample_rate)
        return tts

    def load_asr() -> object:
        from engine.asr.whisper import WhisperASR

        asr = WhisperASR(cfg.asr)
        asr.transcribe(np.zeros(cfg.acoustic.sample_rate, dtype=np.float32))
        return asr

    return {"scorer": load_scorer, "tts": load_tts, "asr": load_asr}
