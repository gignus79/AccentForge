"""First-run download of the ML models with progress (PRD §3.8).

Models live in the Hugging Face cache (shared with other tools on the machine). Progress is
measured from the bytes present on disk, so it does not depend on the download library's
progress hooks and survives a restart of a partial download.
"""

from __future__ import annotations

import fnmatch
import logging
import threading
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Literal

from pydantic import BaseModel

from engine.core.app_config import Component

log = logging.getLogger(__name__)

DownloadState = Literal["idle", "downloading", "done", "error"]


class DownloadProgress(BaseModel):
    state: DownloadState
    bytes_done: int
    bytes_total: int | None  # None until the file list is known
    error: str | None = None


class Fetcher:
    """What the manager needs from the model hub (replaced by a fake in tests)."""

    def total_bytes(self, repo_id: str, patterns: Sequence[str]) -> int | None:
        from huggingface_hub import HfApi

        info = HfApi().model_info(repo_id, files_metadata=True)
        sizes = [
            f.size or 0
            for f in info.siblings or []
            if any(fnmatch.fnmatch(f.rfilename, p) for p in patterns)
        ]
        return sum(sizes) or None

    def bytes_on_disk(self, repo_id: str) -> int:
        from huggingface_hub.constants import HF_HUB_CACHE

        blobs = Path(HF_HUB_CACHE) / f"models--{repo_id.replace('/', '--')}" / "blobs"
        if not blobs.is_dir():
            return 0
        return sum(f.stat().st_size for f in blobs.iterdir() if f.is_file())

    def fetch(self, repo_id: str, patterns: Sequence[str]) -> None:
        from huggingface_hub import snapshot_download  # pyright: ignore[reportUnknownVariableType]

        snapshot_download(repo_id, allow_patterns=list(patterns))


class DownloadManager:
    def __init__(
        self,
        repos: dict[Component, str],
        patterns: dict[Component, list[str]],
        on_done: Callable[[Component], object],
        fetcher: Fetcher | None = None,
    ) -> None:
        self._repos = repos
        self._patterns = patterns
        self._on_done = on_done
        self._fetcher = fetcher or Fetcher()
        self._lock = threading.Lock()
        self._state: dict[Component, DownloadProgress] = {}
        self._baseline: dict[Component, int] = {}
        self._threads: dict[Component, threading.Thread] = {}

    def repo_id(self, name: Component) -> str:
        return self._repos[name]

    def progress(self, name: Component) -> DownloadProgress:
        with self._lock:
            current = self._state.get(name)
            baseline = self._baseline.get(name, 0)
        if current is None:
            return DownloadProgress(state="idle", bytes_done=0, bytes_total=None)
        if current.state != "downloading":
            return current
        done = max(0, self._fetcher.bytes_on_disk(self._repos[name]) - baseline)
        if current.bytes_total is not None:
            done = min(done, current.bytes_total)
        return current.model_copy(update={"bytes_done": done})

    def start(self, name: Component) -> DownloadProgress:
        """Begin downloading in the background (no-op while one is already running)."""
        with self._lock:
            current = self._state.get(name)
            if current is not None and current.state == "downloading":
                return current
            self._state[name] = DownloadProgress(
                state="downloading", bytes_done=0, bytes_total=None
            )
            thread = threading.Thread(
                target=self._run, args=(name,), name=f"download-{name}", daemon=True
            )
            self._threads[name] = thread
        thread.start()
        return self.progress(name)

    def join(self, name: Component, timeout: float | None = None) -> None:
        thread = self._threads.get(name)
        if thread is not None:
            thread.join(timeout)

    def _set(self, name: Component, progress: DownloadProgress) -> None:
        with self._lock:
            self._state[name] = progress

    def _run(self, name: Component) -> None:
        repo, patterns = self._repos[name], self._patterns[name]
        try:
            # Files of another revision may already be in the cache: they do not count.
            total = self._fetcher.total_bytes(repo, patterns)
            with self._lock:
                self._baseline[name] = 0
                self._state[name] = DownloadProgress(
                    state="downloading", bytes_done=0, bytes_total=total
                )
            self._fetcher.fetch(repo, patterns)
        except Exception as exc:
            log.exception("download of %s failed", name)
            self._set(
                name,
                DownloadProgress(
                    state="error",
                    bytes_done=0,
                    bytes_total=None,
                    error=f"{type(exc).__name__}: {exc}",
                ),
            )
            return
        done = self._fetcher.bytes_on_disk(repo)
        self._set(name, DownloadProgress(state="done", bytes_done=done, bytes_total=done))
        self._on_done(name)
