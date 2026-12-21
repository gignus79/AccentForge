"""Disk cache for synthesized model audio, keyed by hash(text, accent, voice, speed, version)."""

from __future__ import annotations

import hashlib
import json
import os
import tempfile
from pathlib import Path

from engine.core.config import Accent


def cache_key(text: str, accent: Accent, voice: str, speed: float, version: str) -> str:
    payload = json.dumps([text, accent, voice, speed, version], ensure_ascii=False)
    return hashlib.sha256(payload.encode()).hexdigest()


class TtsCache:
    def __init__(self, directory: Path) -> None:
        self._dir = directory

    def _path(self, key: str) -> Path:
        return self._dir / key[:2] / f"{key}.wav"

    def get(self, key: str) -> bytes | None:
        path = self._path(key)
        return path.read_bytes() if path.exists() else None

    def put(self, key: str, data: bytes) -> None:
        path = self._path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        # write-then-rename: a crash never leaves a truncated file behind a valid key
        fd, tmp = tempfile.mkstemp(dir=path.parent, suffix=".part")
        with os.fdopen(fd, "wb") as f:
            f.write(data)
        os.replace(tmp, path)
