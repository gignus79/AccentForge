from __future__ import annotations

import io
from collections.abc import Iterator
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf  # pyright: ignore[reportMissingTypeStubs]
from fastapi.testclient import TestClient
from sqlmodel import select

from engine.api.app import create_app
from engine.api.context import EngineContext
from engine.core.audio import Wave, encode_wav
from engine.core.config import Accent
from engine.db.models import Attempt, PhonemeScoreRow, WordScoreRow
from engine.phonetics.results import PhonemeScore, SentenceScore, Timings, WordScore
from tests.conftest import TOKEN, make_ctx

SR = 16000


def tone(seconds: float, amplitude: float = 0.5, sr: int = SR) -> Wave:
    t = np.arange(int(seconds * sr)) / sr
    return (amplitude * np.sin(2 * np.pi * 220 * t)).astype(np.float32)


class FakeTTS:
    def __init__(self) -> None:
        self.calls: list[tuple[str, Accent, str | None, float, int]] = []

    def synthesize(
        self, text: str, accent: Accent, voice: str | None, speed: float, sample_rate: int
    ) -> Wave:
        self.calls.append((text, accent, voice, speed, sample_rate))
        return tone(0.5, sr=sample_rate)


class FakeScorer:
    def __init__(self, overall: list[float]) -> None:
        self._overall = overall

    def score(self, wav: Wave, text: str, accent: Accent) -> SentenceScore:
        overall = self._overall.pop(0)
        words = [
            WordScore(
                idx=i,
                word=w,
                score=overall,
                color="green",
                start_ms=0,
                end_ms=100,
                phonemes=[
                    PhonemeScore(
                        idx=0,
                        expected="ə",
                        detected="ə",
                        score=overall,
                        llr=1.0,
                        error_type="none",
                        start_ms=0,
                        end_ms=100,
                    )
                ],
            )
            for i, w in enumerate(text.split())
        ]
        return SentenceScore(
            text=text,
            accent=accent,
            overall_score=overall,
            color="green",
            words=words,
            free_decode=[],
            duration_ms=round(len(wav) / SR * 1000),
            scorer_version="test",
            timings=Timings(preprocess_ms=0, g2p_ms=0, acoustic_ms=0, scoring_ms=0, total_ms=0),
        )


@pytest.fixture
def fake_tts() -> FakeTTS:
    return FakeTTS()


@pytest.fixture
def app_ctx(tmp_path: Path, fake_tts: FakeTTS) -> EngineContext:
    ctx = make_ctx(
        tmp_path,
        loaders={"tts": lambda: fake_tts, "scorer": lambda: FakeScorer([60.0, 75.0])},
        downloaded=True,
    )
    ctx.models.load("tts").result(timeout=5)
    ctx.models.load("scorer").result(timeout=5)
    return ctx


@pytest.fixture
def api(app_ctx: EngineContext) -> Iterator[TestClient]:
    with TestClient(create_app(app_ctx), headers={"X-Engine-Token": TOKEN}) as c:
        yield c


def wav_upload(wav: Wave) -> dict[str, tuple[str, bytes, str]]:
    return {"audio": ("take.wav", encode_wav(wav, SR), "audio/wav")}


# ---- /tts ---------------------------------------------------------------------------------
def test_tts_uses_user_defaults_and_caches(api: TestClient, fake_tts: FakeTTS) -> None:
    first = api.post("/tts", json={"text": "  The cat   sat. "})
    assert first.status_code == 200
    assert first.headers["content-type"] == "audio/wav"
    assert first.headers["x-tts-cache"] == "miss"
    data, sr = sf.read(io.BytesIO(first.content))  # pyright: ignore[reportUnknownMemberType]
    assert sr == 24000 and len(data) > 0  # pyright: ignore[reportUnknownArgumentType]
    assert fake_tts.calls == [("The cat sat.", "en-US", "af_heart", 1.0, 24000)]

    second = api.post("/tts", json={"text": "The cat sat."})
    assert second.headers["x-tts-cache"] == "hit"
    assert second.content == first.content
    assert len(fake_tts.calls) == 1

    api.post("/tts", json={"text": "The cat sat.", "accent": "en-GB", "speed": 0.85})
    assert fake_tts.calls[-1] == ("The cat sat.", "en-GB", "bf_emma", 0.85, 24000)


@pytest.mark.parametrize(
    "body",
    [
        {"text": ""},
        {"text": "x" * 301},
        {"text": "Hi", "speed": 0.5},
        {"text": "Hi", "accent": "en-GB", "voice": "af_heart"},
    ],
)
def test_tts_rejects_invalid_requests(api: TestClient, body: dict[str, object]) -> None:
    assert api.post("/tts", json=body).status_code == 422


def test_tts_not_ready_is_503_and_starts_loading(tmp_path: Path, fake_tts: FakeTTS) -> None:
    ctx = make_ctx(tmp_path, loaders={"tts": lambda: fake_tts}, downloaded=True)
    with TestClient(create_app(ctx), headers={"X-Engine-Token": TOKEN}) as c:
        r = c.post("/tts", json={"text": "Hello"})
        assert r.status_code == 503
        assert r.json()["detail"]["component"] == "tts"
        ctx.models.load("tts").result(timeout=5)
        assert c.post("/tts", json={"text": "Hello"}).status_code == 200


# ---- /drill/attempts ----------------------------------------------------------------------
def test_attempt_is_scored_saved_and_compared(api: TestClient, app_ctx: EngineContext) -> None:
    form = {"target_text": "The cat sat", "accent": "en-US"}
    r1 = api.post("/drill/attempts", data=form, files=wav_upload(tone(1.0)))
    assert r1.status_code == 200, r1.text
    b1 = r1.json()
    assert b1["previous_overall_score"] is None
    assert [w["word"] for w in b1["result"]["words"]] == ["The", "cat", "sat"]

    form2 = {**form, "session_id": str(b1["session_id"])}
    b2 = api.post("/drill/attempts", data=form2, files=wav_upload(tone(1.0))).json()
    assert b2["session_id"] == b1["session_id"]
    assert b2["previous_overall_score"] == 60.0
    assert b2["result"]["overall_score"] == 75.0

    with app_ctx.db.session() as s:
        attempts = s.exec(select(Attempt)).all()
        assert len(attempts) == 2
        assert len(s.exec(select(WordScoreRow)).all()) == 6
        assert len(s.exec(select(PhonemeScoreRow)).all()) == 6
    recordings = app_ctx.app_cfg.data_path(app_ctx.app_cfg.storage.recordings_dir)
    assert all((recordings / (a.audio_path or "")).is_file() for a in attempts)


@pytest.mark.parametrize(
    ("wav_bytes", "code"),
    [
        (b"not a wav", "audio_unreadable"),
        (encode_wav(tone(0.2), SR), "audio_too_short"),
        (encode_wav(tone(16.0), SR), "audio_too_long"),
        (encode_wav(tone(1.0, amplitude=0.005), SR), "audio_too_quiet"),
    ],
)
def test_bad_recordings_get_a_specific_error(api: TestClient, wav_bytes: bytes, code: str) -> None:
    r = api.post(
        "/drill/attempts",
        data={"target_text": "The cat sat"},
        files={"audio": ("take.wav", wav_bytes, "audio/wav")},
    )
    assert r.status_code == 422
    assert r.json()["detail"]["code"] == code


def test_attempt_validation(api: TestClient) -> None:
    too_long = " ".join(["word"] * 16)
    assert (
        api.post(
            "/drill/attempts", data={"target_text": too_long}, files=wav_upload(tone(1.0))
        ).status_code
        == 422
    )
    r = api.post(
        "/drill/attempts",
        data={"target_text": "The cat sat", "session_id": "999"},
        files=wav_upload(tone(1.0)),
    )
    assert r.status_code == 404


def test_resampled_input_is_accepted(api: TestClient) -> None:
    wav48 = encode_wav(tone(1.0, sr=48000), 48000)
    r = api.post(
        "/drill/attempts",
        data={"target_text": "The cat sat"},
        files={"audio": ("take.wav", wav48, "audio/wav")},
    )
    assert r.status_code == 200
    assert r.json()["result"]["duration_ms"] == 1000
