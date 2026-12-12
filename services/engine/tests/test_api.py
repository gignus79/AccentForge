from __future__ import annotations

from fastapi.testclient import TestClient

from engine.api.app import create_app
from engine.core.app_config import default_app_config
from engine.core.config import default_scoring_config
from engine.core.jobs import HeavyJobQueue
from engine.core.models import ModelManager
from engine.phonetics.version import scorer_version

TOKEN = "test-token"


def _client() -> TestClient:
    app_cfg = default_app_config()
    app_cfg = app_cfg.model_copy(
        update={"models": app_cfg.models.model_copy(update={"prewarm": False})}
    )
    jobs = HeavyJobQueue()
    models = ModelManager({"scorer": lambda: "S"}, jobs, lambda _n: False)
    app = create_app(app_cfg, default_scoring_config(), TOKEN, models, jobs)
    return TestClient(app)


def _auth() -> dict[str, str]:
    return {default_app_config().server.token_header: TOKEN}


def test_requests_without_valid_token_are_rejected() -> None:
    with _client() as c:
        assert c.get("/health").status_code == 401
        assert c.get("/health", headers={"X-Engine-Token": "wrong"}).status_code == 401


def test_health_reports_versions_and_components() -> None:
    with _client() as c:
        r = c.get("/health", headers=_auth())
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    assert body["scorer_version"] == scorer_version(default_scoring_config())
    assert body["components"] == [
        {"name": "scorer", "status": "not_downloaded", "error": None, "load_seconds": None}
    ]


def test_cors_preflight_allowed_only_for_tauri_origins() -> None:
    header = default_app_config().server.token_header
    req = {"Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": header}
    with _client() as c:
        ok = c.options("/health", headers={"Origin": "tauri://localhost", **req})
        bad = c.options("/health", headers={"Origin": "https://evil.example", **req})
        denied = c.get("/health", headers={"Origin": "tauri://localhost"})
    assert ok.status_code == 200
    assert ok.headers["access-control-allow-origin"] == "tauri://localhost"
    assert "access-control-allow-origin" not in bad.headers
    # a 401 still carries CORS headers, so the UI can read the error
    assert denied.status_code == 401
    assert denied.headers["access-control-allow-origin"] == "tauri://localhost"
