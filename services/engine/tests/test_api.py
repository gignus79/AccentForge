from __future__ import annotations

from fastapi.testclient import TestClient

from engine.api.app import create_app
from engine.api.context import EngineContext
from engine.phonetics.version import scorer_version


def test_requests_without_valid_token_are_rejected(ctx: EngineContext) -> None:
    with TestClient(create_app(ctx)) as c:
        assert c.get("/health").status_code == 401
        assert c.get("/health", headers={"X-Engine-Token": "wrong"}).status_code == 401
        assert c.get("/settings").status_code == 401


def test_health_reports_versions_and_components(client: TestClient, ctx: EngineContext) -> None:
    r = client.get("/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    assert body["scorer_version"] == scorer_version(ctx.scoring_cfg)
    assert body["components"] == [
        {"name": "scorer", "status": "not_downloaded", "error": None, "load_seconds": None}
    ]


def test_cors_preflight_allowed_only_for_tauri_origins(ctx: EngineContext) -> None:
    header = ctx.app_cfg.server.token_header
    req = {"Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": header}
    with TestClient(create_app(ctx)) as c:
        ok = c.options("/health", headers={"Origin": "tauri://localhost", **req})
        bad = c.options("/health", headers={"Origin": "https://evil.example", **req})
        denied = c.get("/health", headers={"Origin": "tauri://localhost"})
    assert ok.status_code == 200
    assert ok.headers["access-control-allow-origin"] == "tauri://localhost"
    assert "access-control-allow-origin" not in bad.headers
    # a 401 still carries CORS headers, so the UI can read the error
    assert denied.status_code == 401
    assert denied.headers["access-control-allow-origin"] == "tauri://localhost"
