"""Real scorer behind the HTTP API: Kokoro reference audio must come out well (PRD §3.7)."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from engine.api.app import create_app
from engine.core.components import make_loaders
from engine.core.config import default_scoring_config
from engine.core.fixtures import fixture_path, load_catalog
from tests.conftest import TOKEN, make_ctx


@pytest.mark.slow
def test_kokoro_reference_scores_green_through_the_api(tmp_path: Path) -> None:
    cfg = default_scoring_config()
    ctx = make_ctx(tmp_path, loaders={"scorer": make_loaders(cfg)["scorer"]}, downloaded=True)
    ctx.models.load("scorer").result(timeout=120)
    sentence = load_catalog().sentences[0]
    wav = fixture_path(sentence.id, "en-US", "kokoro", "af_heart").read_bytes()
    with TestClient(create_app(ctx), headers={"X-Engine-Token": TOKEN}) as c:
        r = c.post(
            "/drill/attempts",
            data={"target_text": sentence.text, "accent": "en-US"},
            files={"audio": ("ref.wav", wav, "audio/wav")},
        )
    assert r.status_code == 200, r.text
    result = r.json()["result"]
    assert result["overall_score"] >= cfg.thresholds.green
    assert result["timings"]["total_ms"] < 2000  # PRD §8: colors within 2 s
