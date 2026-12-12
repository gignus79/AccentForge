from __future__ import annotations

import threading

import pytest

from engine.core.app_config import Component
from engine.core.jobs import HeavyJobQueue
from engine.core.models import ComponentNotReadyError, ModelManager


def _status(m: ModelManager) -> dict[str, str]:
    return {s.name: s.status for s in m.statuses()}


def test_prewarm_loads_downloaded_components_in_order() -> None:
    order: list[str] = []
    loaders = {
        "scorer": lambda: order.append("scorer") or "S",
        "tts": lambda: order.append("tts") or "T",
        "asr": lambda: order.append("asr") or "A",
    }
    downloaded: set[Component] = {"scorer", "tts"}
    m = ModelManager(loaders, HeavyJobQueue(), lambda n: n in downloaded)  # pyright: ignore[reportArgumentType]
    assert _status(m) == {"scorer": "not_loaded", "tts": "not_loaded", "asr": "not_downloaded"}

    m.prewarm(["scorer", "tts", "asr"])
    m.load("tts").result(timeout=5)

    assert order == ["scorer", "tts"]
    assert _status(m) == {"scorer": "ready", "tts": "ready", "asr": "not_downloaded"}
    assert m.get("scorer") == "S"
    with pytest.raises(ComponentNotReadyError) as exc:
        m.get("asr")
    assert exc.value.status == "not_downloaded"


def test_load_is_idempotent_and_reports_loading() -> None:
    gate = threading.Event()
    calls: list[int] = []

    def slow() -> object:
        calls.append(1)
        gate.wait(5)
        return "S"

    m = ModelManager({"scorer": slow}, HeavyJobQueue(), lambda _n: True)
    first = m.load("scorer")
    second = m.load("scorer")
    assert first is second
    assert _status(m)["scorer"] == "loading"
    with pytest.raises(ComponentNotReadyError):
        m.get("scorer")
    gate.set()
    assert first.result(timeout=5) == "S"
    assert calls == [1]


def test_failed_load_reports_error_and_can_retry() -> None:
    attempts: list[int] = []

    def flaky() -> object:
        attempts.append(1)
        if len(attempts) == 1:
            raise OSError("disk full")
        return "S"

    m = ModelManager({"scorer": flaky}, HeavyJobQueue(), lambda _n: True)
    with pytest.raises(OSError):
        m.load("scorer").result(timeout=5)
    status = m.statuses()[0]
    assert status.status == "error"
    assert status.error == "OSError: disk full"

    assert m.load("scorer").result(timeout=5) == "S"
    assert _status(m)["scorer"] == "ready"
