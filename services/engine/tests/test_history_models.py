"""History of attempts, retention of recordings, model status and first-run download."""

from __future__ import annotations

import threading
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from pathlib import Path

from fastapi.testclient import TestClient
from sqlmodel import select

from engine.api.app import create_app
from engine.api.context import EngineContext
from engine.core.app_config import Component
from engine.core.audio import encode_wav
from engine.core.downloads import DownloadManager, Fetcher
from engine.core.retention import purge_recordings
from engine.db.attempts_repo import ensure_drill_session, save_attempt
from engine.db.models import Attempt, PhonemeScoreRow, WordScoreRow
from tests.conftest import TOKEN, make_ctx
from tests.fakes import SR, THINK, LexiconScorer, sentence_score, tone, word_score


def drill(api: TestClient, text: str = "I think so") -> dict[str, object]:
    r = api.post(
        "/drill/attempts",
        files={"audio": ("take.wav", encode_wav(tone(1.0), SR), "audio/wav")},
        data={"target_text": text},
    )
    assert r.status_code == 200, r.text
    return r.json()


def scoring_ctx(tmp_path: Path) -> EngineContext:
    ctx = make_ctx(tmp_path, loaders={"scorer": lambda: LexiconScorer(THINK)}, downloaded=True)
    ctx.models.load("scorer").result(timeout=5)
    return ctx


# ---- history ------------------------------------------------------------------------------


def test_history_lists_newest_first_with_paging_and_details(tmp_path: Path) -> None:
    ctx = scoring_ctx(tmp_path)
    with TestClient(create_app(ctx), headers={"X-Engine-Token": TOKEN}) as api:
        first = drill(api, "I think so")
        second = drill(api, "So I think")

        page = api.get("/attempts", params={"limit": 1}).json()
        assert (page["total"], page["limit"], page["offset"]) == (2, 1, 0)
        item = page["items"][0]
        assert item["attempt_id"] == second["attempt_id"] and item["text"] == "So I think"
        assert (item["mode"], item["accent"], item["comparable"], item["has_audio"]) == (
            "drill",
            "en-US",
            True,
            True,
        )
        assert item["created_at"].endswith(("Z", "+00:00"))  # an instant, never a bare local time
        rest = api.get("/attempts", params={"limit": 1, "offset": 1}).json()["items"]
        assert [i["attempt_id"] for i in rest] == [first["attempt_id"]]
        assert api.get("/attempts", params={"mode": "conversation"}).json()["total"] == 0
        assert api.get("/attempts", params={"limit": 0}).status_code == 422

        detail = api.get(f"/attempts/{first['attempt_id']}").json()
        assert detail["target_text"] == "I think so" and detail["transcript"] is None
        assert [w["word"] for w in detail["words"]] == ["I", "think", "so"]
        assert detail["words"][1]["phonemes"][0]["detected"] == "t"
        assert detail["focus"][0]["tip_id"] == "th-voiceless"
        assert detail["fluency"] is None
        assert api.get("/attempts/999").status_code == 404

        audio = api.get(f"/attempts/{first['attempt_id']}/audio")
        assert audio.status_code == 200 and audio.headers["content-type"] == "audio/wav"
        assert audio.content[:4] == b"RIFF"
        assert api.get("/attempts/999/audio").status_code == 404


def test_attempts_of_an_older_scorer_are_listed_but_not_comparable(tmp_path: Path) -> None:
    ctx = make_ctx(tmp_path)
    sid = ensure_drill_session(ctx.db, None, "en-GB")
    words = [word_score(0, "think", THINK["think"])]
    old = sentence_score("think", words, "en-GB").model_copy(update={"scorer_version": "0.0.1"})
    save_attempt(ctx.db, sid, "think", None, old)
    with TestClient(create_app(ctx), headers={"X-Engine-Token": TOKEN}) as api:
        item = api.get("/attempts").json()["items"][0]
        assert (item["comparable"], item["has_audio"], item["accent"]) == (False, False, "en-GB")


def test_audio_path_cannot_leave_the_recordings_folder(tmp_path: Path) -> None:
    ctx = scoring_ctx(tmp_path)
    secret = tmp_path / "secret.wav"
    secret.write_bytes(b"RIFF....")
    with TestClient(create_app(ctx), headers={"X-Engine-Token": TOKEN}) as api:
        attempt_id = drill(api)["attempt_id"]
        with ctx.db.session() as s:
            row = s.get(Attempt, attempt_id)
            assert row is not None
            row.audio_path = "../../secret.wav"
            s.add(row)
            s.commit()
        assert api.get(f"/attempts/{attempt_id}/audio").status_code == 404
        assert api.delete("/recordings").json() == {"removed": 1}
    assert secret.exists()  # a stored path that points outside is never followed


# ---- retention ----------------------------------------------------------------------------


def test_retention_removes_old_audio_and_keeps_the_scores(tmp_path: Path) -> None:
    ctx = scoring_ctx(tmp_path)
    recordings = ctx.app_cfg.data_path(ctx.app_cfg.storage.recordings_dir)
    with TestClient(create_app(ctx), headers={"X-Engine-Token": TOKEN}) as api:
        old_id = drill(api)["attempt_id"]
        new_id = drill(api)["attempt_id"]
    with ctx.db.session() as s:
        old = s.get(Attempt, old_id)
        assert old is not None and old.audio_path is not None
        old_file = recordings / old.audio_path
        old.created_at = datetime.now(UTC) - timedelta(days=40)
        s.add(old)
        s.commit()
    assert old_file.is_file()

    assert purge_recordings(ctx.db, recordings, retention_days=30) == 1
    assert not old_file.exists()
    with ctx.db.session() as s:
        old, new = s.get(Attempt, old_id), s.get(Attempt, new_id)
        assert old is not None and new is not None
        assert old.audio_path is None and old.overall_score > 0  # the score stays
        assert new.audio_path is not None and (recordings / new.audio_path).is_file()
        assert len(s.exec(select(WordScoreRow)).all()) == 6
        assert len(s.exec(select(PhonemeScoreRow)).all()) > 0
    assert purge_recordings(ctx.db, recordings, retention_days=30) == 0  # nothing left to do

    assert purge_recordings(ctx.db, recordings, retention_days=None) == 1  # "delete all now"
    assert not any(recordings.rglob("*.wav"))
    assert not any(p.is_dir() for p in recordings.iterdir())  # empty session folders go too


def test_retention_runs_at_startup_with_the_users_setting(tmp_path: Path) -> None:
    ctx = scoring_ctx(tmp_path)
    with TestClient(create_app(ctx), headers={"X-Engine-Token": TOKEN}) as api:
        attempt_id = drill(api)["attempt_id"]
        assert api.put("/settings", json={"recording_retention_days": 7}).status_code == 200
    with ctx.db.session() as s:
        row = s.get(Attempt, attempt_id)
        assert row is not None
        row.created_at = datetime.now(UTC) - timedelta(days=8)
        s.add(row)
        s.commit()

    with TestClient(create_app(ctx), headers={"X-Engine-Token": TOKEN}):
        pass  # start and stop: the cleanup runs in the lifespan
    with ctx.db.session() as s:
        row = s.get(Attempt, attempt_id)
        assert row is not None and row.audio_path is None


# ---- models and downloads -----------------------------------------------------------------


class FakeFetcher(Fetcher):
    def __init__(self, fail: bool = False) -> None:
        self.fail = fail
        self.on_disk = 0
        self.release = threading.Event()
        self.started = threading.Event()
        self.fetched: list[tuple[str, list[str]]] = []

    def total_bytes(self, repo_id: str, patterns: Sequence[str]) -> int | None:
        return 1000

    def bytes_on_disk(self, repo_id: str) -> int:
        return self.on_disk

    def fetch(self, repo_id: str, patterns: Sequence[str]) -> None:
        self.fetched.append((repo_id, list(patterns)))
        self.on_disk = 400
        self.started.set()
        assert self.release.wait(timeout=5)
        if self.fail:
            raise OSError("disk full")
        self.on_disk = 1000


def manager(fetcher: FakeFetcher, done: list[Component]) -> DownloadManager:
    return DownloadManager(
        {"scorer": "org/scorer", "tts": "org/tts", "asr": "org/asr"},
        {"scorer": ["*.bin"], "tts": ["*.pth"], "asr": ["*.safetensors"]},
        on_done=done.append,
        fetcher=fetcher,
    )


def test_download_reports_progress_then_loads_the_model() -> None:
    fetcher, done = FakeFetcher(), list[Component]()
    downloads = manager(fetcher, done)
    assert downloads.progress("asr").state == "idle"

    downloads.start("asr")
    assert fetcher.started.wait(timeout=5)
    running = downloads.progress("asr")
    assert (running.state, running.bytes_done, running.bytes_total) == ("downloading", 400, 1000)
    assert downloads.start("asr").state == "downloading" and len(fetcher.fetched) == 1  # no restart

    fetcher.release.set()
    downloads.join("asr", timeout=5)
    finished = downloads.progress("asr")
    assert (finished.state, finished.bytes_done, finished.bytes_total) == ("done", 1000, 1000)
    assert done == ["asr"] and fetcher.fetched == [("org/asr", ["*.safetensors"])]


def test_failed_download_is_reported_and_can_be_retried() -> None:
    fetcher, done = FakeFetcher(fail=True), list[Component]()
    downloads = manager(fetcher, done)
    fetcher.release.set()
    downloads.start("tts")
    downloads.join("tts", timeout=5)
    failed = downloads.progress("tts")
    assert failed.state == "error" and failed.error == "OSError: disk full" and done == []

    fetcher.fail = False
    downloads.start("tts")
    downloads.join("tts", timeout=5)
    assert downloads.progress("tts").state == "done" and done == ["tts"]


def test_models_endpoints_download_what_is_missing(tmp_path: Path) -> None:
    present: set[str] = {"scorer"}
    fetcher, done = FakeFetcher(), list[Component]()
    fetcher.release.set()
    base = make_ctx(tmp_path)
    from engine.core.models import ModelManager

    models = ModelManager(
        {"scorer": lambda: "S", "tts": lambda: "T", "asr": lambda: "A"},
        base.jobs,
        lambda name: name in present,
    )

    def loaded(name: Component) -> None:
        present.add(name)
        done.append(name)
        models.load(name).result(timeout=5)

    downloads = DownloadManager(
        {"scorer": "org/scorer", "tts": "org/tts", "asr": "org/asr"},
        {"scorer": ["*.bin"], "tts": ["*.pth"], "asr": ["*.safetensors"]},
        on_done=loaded,
        fetcher=fetcher,
    )
    ctx = EngineContext(**{**base.__dict__, "models": models, "downloads": downloads})

    with TestClient(create_app(ctx), headers={"X-Engine-Token": TOKEN}) as api:
        before = api.get("/models/status").json()
        assert before["all_ready"] is False and sorted(before["missing"]) == ["asr", "tts"]
        by_name = {m["name"]: m for m in before["models"]}
        assert (
            by_name["tts"]["repo_id"] == "org/tts" and by_name["tts"]["download"]["state"] == "idle"
        )
        assert by_name["scorer"]["status"] == "not_loaded"

        started = api.post("/models/download", json={})
        assert started.status_code == 202
        for name in ("tts", "asr"):
            downloads.join(name, timeout=5)  # pyright: ignore[reportArgumentType]
        models.load("scorer").result(timeout=5)

        after = api.get("/models/status").json()
        assert after["all_ready"] is True and after["missing"] == []
        assert sorted(done) == ["asr", "tts"]
        assert {m["download"]["state"] for m in after["models"]} == {"idle", "done"}
