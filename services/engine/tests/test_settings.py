from __future__ import annotations

import logging

import pytest
from fastapi.testclient import TestClient

from engine.api.context import EngineContext
from engine.core.secrets import RedactingFilter, redact

FAKE_KEY = "sk-ant-api03-FAKEfakeFAKE_fake-0123456789"


def test_defaults_come_from_config(client: TestClient, ctx: EngineContext) -> None:
    body = client.get("/settings").json()
    d = ctx.app_cfg.user_defaults
    assert body["has_api_key"] is False
    assert body["settings"]["accent"] == d.accent
    assert body["settings"]["coach_model"] == d.coach_model
    assert body["settings"]["tts_voice"] == d.tts_voice
    assert body["settings"]["microphone_device_id"] is None


def test_partial_update_persists_and_merges(client: TestClient) -> None:
    r = client.put("/settings", json={"accent": "en-GB", "tts_voice": {"en-GB": "bm_george"}})
    assert r.status_code == 200
    s = client.get("/settings").json()["settings"]
    assert s["accent"] == "en-GB"
    assert s["tts_voice"] == {"en-US": "af_heart", "en-GB": "bm_george"}
    assert s["tts_speed"] == 1.0  # untouched


@pytest.mark.parametrize(
    "bad",
    [
        {"tts_speed": 0.5},
        {"recording_retention_days": 0},
        {"monthly_spend_limit_usd": -1},
        {"tts_voice": {"en-GB": "af_heart"}},
        {"coach_model": "  "},
        {"accent": "en-AU"},
    ],
)
def test_invalid_updates_are_rejected_and_not_saved(
    client: TestClient, bad: dict[str, object]
) -> None:
    before = client.get("/settings").json()
    assert client.put("/settings", json=bad).status_code == 422
    assert client.get("/settings").json() == before


def test_api_key_is_write_only(client: TestClient, ctx: EngineContext) -> None:
    assert client.put("/settings/api-key", json={"api_key": "not-a-key"}).status_code == 422
    r = client.put("/settings/api-key", json={"api_key": f"  {FAKE_KEY}\n"})
    assert r.json() == {"has_api_key": True}
    assert ctx.keys.get() == FAKE_KEY
    body = client.get("/settings").text
    assert "sk-ant" not in body
    assert client.get("/settings").json()["has_api_key"] is True

    assert client.delete("/settings/api-key").json() == {"has_api_key": False}
    assert ctx.keys.get() is None
    assert client.delete("/settings/api-key").status_code == 200  # idempotent


def test_keys_are_redacted_in_logs(caplog: pytest.LogCaptureFixture) -> None:
    assert redact(f"key={FAKE_KEY} end") == "key=sk-ant-*** end"
    logger = logging.getLogger("test.redact")
    caplog.handler.addFilter(RedactingFilter())
    with caplog.at_level(logging.INFO):
        logger.info("calling with %s", FAKE_KEY)
    assert FAKE_KEY not in caplog.text
    assert "sk-ant-***" in caplog.text
