"""End-to-end: the real `engine` process (no models loaded)."""

from __future__ import annotations

import os
import re
import subprocess
import sys
import time
from pathlib import Path

import httpx

READY = re.compile(r"^ENGINE_READY port=(\d+) token=(\S+)$")


def _start(tmp_path: Path, *extra: str) -> tuple[subprocess.Popen[str], int, str]:
    proc = subprocess.Popen(
        [sys.executable, "-m", "engine.cli", "--no-prewarm", *extra],
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        text=True,
        env={**os.environ, "ACCENTFORGE_DATA_DIR": str(tmp_path / "data")},
    )
    assert proc.stdout is not None
    line = proc.stdout.readline().strip()
    m = READY.match(line)
    assert m, f"unexpected first line: {line!r}"
    return proc, int(m.group(1)), m.group(2)


def test_engine_prints_ready_line_and_serves_health(tmp_path: Path) -> None:
    proc, port, token = _start(tmp_path)
    try:
        r = httpx.get(f"http://127.0.0.1:{port}/health", headers={"X-Engine-Token": token})
        assert r.status_code == 200
        assert {c["name"] for c in r.json()["components"]} == {"scorer", "tts", "asr"}
        assert (tmp_path / "data").is_dir()
    finally:
        proc.kill()
        proc.wait()


def test_engine_exits_when_parent_dies(tmp_path: Path) -> None:
    parent = subprocess.Popen(["sleep", "60"])
    proc, port, token = _start(tmp_path, "--parent-pid", str(parent.pid))
    try:
        r = httpx.get(f"http://127.0.0.1:{port}/health", headers={"X-Engine-Token": token})
        assert r.status_code == 200
        parent.kill()
        parent.wait()
        deadline = time.monotonic() + 15
        while proc.poll() is None and time.monotonic() < deadline:
            time.sleep(0.2)
        assert proc.poll() is not None, "engine still running after its parent died"
    finally:
        parent.kill()
        proc.kill()
        proc.wait()
