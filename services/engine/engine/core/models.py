"""Lifecycle of the ML components (scorer, TTS, ASR): download check, background load, status.

Loading goes through the heavy-job queue, so at most one model loads (or runs) at a time.
The manager knows nothing about the models themselves: loaders are injected, which keeps it
testable without ML dependencies.
"""

from __future__ import annotations

import logging
import threading
import time
from collections.abc import Callable, Iterable
from concurrent.futures import Future
from typing import Literal

from pydantic import BaseModel

from engine.core.app_config import Component
from engine.core.jobs import HeavyJobQueue

log = logging.getLogger(__name__)

Status = Literal["not_downloaded", "not_loaded", "loading", "ready", "error"]


class ComponentStatus(BaseModel):
    name: Component
    status: Status
    error: str | None = None
    load_seconds: float | None = None


class ComponentNotReadyError(RuntimeError):
    def __init__(self, name: Component, status: Status) -> None:
        super().__init__(f"component {name!r} is {status}")
        self.name = name
        self.status = status


class _Slot:
    def __init__(self, loader: Callable[[], object]) -> None:
        self.loader = loader
        self.instance: object | None = None
        self.status: Status = "not_loaded"
        self.error: str | None = None
        self.load_seconds: float | None = None
        self.future: Future[object] | None = None


class ModelManager:
    def __init__(
        self,
        loaders: dict[Component, Callable[[], object]],
        jobs: HeavyJobQueue,
        is_downloaded: Callable[[Component], bool],
    ) -> None:
        self._slots: dict[Component, _Slot] = {name: _Slot(fn) for name, fn in loaders.items()}
        self._jobs = jobs
        self._is_downloaded = is_downloaded
        self._lock = threading.Lock()

    def statuses(self) -> list[ComponentStatus]:
        with self._lock:
            out: list[ComponentStatus] = []
            for name, slot in self._slots.items():
                status = slot.status
                if status == "not_loaded" and not self._is_downloaded(name):
                    status = "not_downloaded"
                out.append(
                    ComponentStatus(
                        name=name, status=status, error=slot.error, load_seconds=slot.load_seconds
                    )
                )
            return out

    def load(self, name: Component) -> Future[object]:
        """Schedule loading (idempotent): returns the pending or completed load."""
        with self._lock:
            slot = self._slots[name]
            if slot.future is not None and slot.status in ("loading", "ready"):
                return slot.future
            slot.status, slot.error = "loading", None
            slot.future = self._jobs.submit(lambda: self._do_load(name))
            return slot.future

    def prewarm(self, order: Iterable[Component]) -> None:
        """Load every downloaded component in the given order, in the background."""
        for name in order:
            if name in self._slots and self._is_downloaded(name):
                self.load(name)

    def get(self, name: Component) -> object:
        with self._lock:
            slot = self._slots[name]
            if slot.status != "ready" or slot.instance is None:
                status = slot.status
                if status == "not_loaded" and not self._is_downloaded(name):
                    status = "not_downloaded"
                raise ComponentNotReadyError(name, status)
            return slot.instance

    def _do_load(self, name: Component) -> object:
        slot = self._slots[name]
        t0 = time.perf_counter()
        try:
            instance = slot.loader()
        except Exception as exc:
            log.exception("loading %s failed", name)
            with self._lock:
                slot.status, slot.error = "error", f"{type(exc).__name__}: {exc}"
            raise
        with self._lock:
            slot.instance = instance
            slot.status = "ready"
            slot.load_seconds = round(time.perf_counter() - t0, 2)
        log.info("%s ready in %.1f s", name, slot.load_seconds)
        return instance
