"""Fluency metrics from word timestamps, and the lazy /drill/attempts/{id}/fluency endpoint."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from engine.api.app import create_app
from engine.asr.whisper import AsrWord
from engine.core.app_config import default_app_config
from engine.core.audio import encode_wav
from engine.fluency.metrics import check_words, compute_fluency, normalize_word
from tests.conftest import TOKEN, make_ctx
from tests.fakes import SR, THINK, FakeAsr, LexiconScorer, timed, tone

CFG = default_app_config().fluency


def test_rate_pauses_fillers_and_repetitions() -> None:
    # 6 spoken words (two are fillers), one long pause, one immediate repetition
    words = timed("I I think | um that it's uh fine")
    m = compute_fluency(words, CFG)

    assert m.word_count == 6  # I I think that it's fine: fillers are not counted as words
    assert m.fillers == ["um", "uh"] and m.filler_count == 2
    assert m.repetitions == ["i"] and m.repetition_count == 1
    assert m.pause_count == 1 and m.long_pause_count == 1
    assert m.pauses[0].after_word_idx == 2 and m.pauses[0].duration_ms == 1050
    assert m.longest_pause_ms == m.pause_ms_total == 1050
    assert m.duration_ms == words[-1].end_ms - words[0].start_ms
    assert m.speech_ms == m.duration_ms - 1050
    assert m.articulation_wpm > m.wpm > 0


def test_pace_follows_the_configured_bounds() -> None:
    slow = compute_fluency(timed("one two three", word_ms=500, gap_ms=250), CFG)
    fast = compute_fluency(timed("one two three four five six", word_ms=150, gap_ms=20), CFG)
    ok = compute_fluency(timed("one two three four five six", word_ms=300, gap_ms=100), CFG)
    assert (slow.pace, ok.pace, fast.pace) == ("slow", "ok", "fast")
    assert slow.wpm < CFG.wpm_slow < ok.wpm < CFG.wpm_fast < fast.wpm


def test_empty_and_punctuation_only_input() -> None:
    assert compute_fluency([], CFG).word_count == 0
    only_marks = [AsrWord(word="...", start_ms=0, end_ms=100, probability=0.5)]
    m = compute_fluency(only_marks, CFG)
    assert (m.word_count, m.wpm, m.pace, m.pause_count) == (0, 0.0, "ok", 0)


def test_normalize_word() -> None:
    assert [normalize_word(w) for w in [" Don’t,", "Hello!", "—", "it's"]] == [
        "don't",
        "hello",
        "",
        "it's",
    ]


def test_check_words_reports_skipped_and_added_words_only() -> None:
    target = ["I", "think", "that", "it", "is", "fine"]
    assert check_words(target, ["I", "think", "it", "is", "fine"], CFG).missing == ["that"]
    added = check_words(target, ["I", "think", "that", "it", "is", "really", "fine"], CFG)
    assert (added.missing, added.extra) == ([], ["really"])
    # a misheard word is the scorer's business, and a filler is not an added word
    misheard = check_words(target, ["I", "sink", "um", "that", "it", "is", "fine"], CFG)
    assert (misheard.missing, misheard.extra) == ([], [])


def test_fluency_endpoint_runs_the_asr_once_and_keeps_the_result(tmp_path: Path) -> None:
    asr = FakeAsr("I think | um so")
    ctx = make_ctx(
        tmp_path,
        loaders={"scorer": lambda: LexiconScorer(THINK), "asr": lambda: asr},
        downloaded=True,
    )
    ctx.models.load("scorer").result(timeout=5)
    with TestClient(create_app(ctx), headers={"X-Engine-Token": TOKEN}) as api:
        attempt = api.post(
            "/drill/attempts",
            files={"audio": ("take.wav", encode_wav(tone(1.5), SR), "audio/wav")},
            data={"target_text": "I think that so"},
        ).json()
        url = f"/drill/attempts/{attempt['attempt_id']}/fluency"

        assert api.get(url).status_code == 503  # the recogniser is not loaded yet
        ctx.models.load("asr").result(timeout=5)

        first = api.get(url).json()
        assert first["status"] == "ok"
        assert first["transcript"] == "I think um so"
        assert first["metrics"]["filler_count"] == 1 and first["metrics"]["pause_count"] == 1
        assert first["word_check"] == {"missing": ["that"], "extra": []}

        again = api.get(url).json()
        assert again["metrics"] == first["metrics"] and again["word_check"] == first["word_check"]
        assert asr.calls == 1  # the second answer comes from the stored attempt

        assert api.get("/drill/attempts/999/fluency").status_code == 404


def test_fluency_endpoint_without_the_recording(tmp_path: Path) -> None:
    ctx = make_ctx(
        tmp_path,
        loaders={"scorer": lambda: LexiconScorer(), "asr": lambda: FakeAsr("hello")},
        downloaded=True,
    )
    ctx.models.load("scorer").result(timeout=5)
    ctx.models.load("asr").result(timeout=5)
    with TestClient(create_app(ctx), headers={"X-Engine-Token": TOKEN}) as api:
        attempt = api.post(
            "/drill/attempts",
            files={"audio": ("take.wav", encode_wav(tone(1.0), SR), "audio/wav")},
            data={"target_text": "hello"},
        ).json()
        assert api.delete("/recordings").json() == {"removed": 1}
        body = api.get(f"/drill/attempts/{attempt['attempt_id']}/fluency").json()
        assert (body["status"], body["reason"]) == ("unavailable", "no_recording")
        assert body["message"]
