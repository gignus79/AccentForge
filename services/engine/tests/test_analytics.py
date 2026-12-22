"""Weak-point statistics, the recovery session and Claude-written drill sentences."""

from __future__ import annotations

from collections.abc import Callable, Iterator
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlmodel import select

from engine.api.app import create_app
from engine.api.context import EngineContext
from engine.core.analytics import Observation, insertion_stats, sound_stats, streak_days
from engine.core.app_config import default_app_config
from engine.core.recovery import PoolSentence, pick_sentences
from engine.core.timeutil import as_utc, local_day
from engine.db.attempts_repo import ensure_drill_session, save_attempt
from engine.db.models import Attempt, DrillSentence, LlmCall
from engine.llm.client import LlmError
from engine.llm.generation import TargetSound, check_generated, generation_user_prompt
from engine.llm.schemas import GeneratedDrillSet, GeneratedSentence
from engine.phonetics.tips import default_tips
from tests.conftest import TOKEN, make_ctx
from tests.fakes import KEY, THINK, FakeG2P, ScriptedLlm, sentence_score, word_score

TIPS = default_tips()
NOW = datetime(2026, 12, 20, 12, 0, tzinfo=UTC)
G2P = FakeG2P(
    {
        "think": ["θ", "ɪ", "ŋ", "k"],
        "three": ["θ", "ɹ", "iː"],
        "thin": ["θ", "ɪ", "n"],
        "things": ["θ", "ɪ", "ŋ", "z"],
        "happy": ["h", "æ", "p", "i"],
        "hat": ["h", "æ", "t"],
        "cat": ["k", "æ", "t"],
        "the": ["ð", "ə"],
    }
)


def obs(
    expected: str | None,
    detected: str | None,
    score: float,
    error: str = "none",
    word: str = "think",
    days_ago: int = 0,
    attempt_id: int = 1,
) -> Observation:
    return Observation(
        attempt_id, NOW - timedelta(days=days_ago), word, expected, detected, score, error
    )


# ---- pure aggregation ---------------------------------------------------------------------


def test_sounds_are_grouped_by_card_and_ranked_weakest_first() -> None:
    observations = [
        obs("θ", "t", 10, "substitution", "think", days_ago=3),
        obs("θ", "t", 20, "substitution", "three", days_ago=3),
        obs("θ", "s", 30, "substitution", "thin", days_ago=1),
        obs("θ", "θ", 80, word="Three", days_ago=0),
        obs("ə", "ə", 90, word="the"),
        obs("ɐ", "ɐ", 70, word="about"),  # same card as the schwa
        obs("ə", "ə", 80, word="the"),
        obs("k", "k", 95, word="think"),  # one observation only: not enough
        obs(None, "ə", 0, "insertion", "stop"),  # insertions are counted apart
    ]
    stats = sound_stats(observations, TIPS, min_observations=3, max_confusions=2, max_examples=2)

    assert [s.key for s in stats] == ["th-voiceless", "schwa"]
    th = stats[0]
    assert (th.count, th.error_count, th.error_rate) == (4, 3, 0.75)
    assert th.mean_score == 35.0 and th.phonemes == ["θ"]
    assert [(c.detected, c.count) for c in th.confusions] == [("t", 2), ("s", 1)]
    assert th.examples == ["think", "three"]  # worst first, one entry per word
    assert [p.count for p in th.trend] == [2, 1, 1] and th.trend[0].mean_score == 15.0
    assert th.change == 40.0  # recent half (30, 80) minus older half (10, 20)
    assert th.tip_id == "th-voiceless" and th.group_id == "th"

    schwa = stats[1]
    assert schwa.phonemes == ["ɐ", "ə"] and schwa.error_count == 0
    assert schwa.change is None  # three observations: halves too small to compare


def test_insertions_are_grouped_by_their_own_cards() -> None:
    observations = [
        obs(None, "ə", 0, "insertion", "stop"),
        obs(None, "ə", 0, "insertion", "Big"),
        obs(None, "ʔ", 0, "insertion", "uh"),
        obs("θ", "t", 10, "substitution"),
    ]
    stats = insertion_stats(observations, TIPS, max_examples=3)
    assert [(s.key, s.count, s.examples) for s in stats] == [
        ("epenthesis", 2, ["stop", "big"]),
        ("ʔ", 1, ["uh"]),
    ]
    assert stats[0].tip_id == "epenthesis" and stats[1].tip_id is None


def test_streak_counts_consecutive_days_up_to_today_or_yesterday() -> None:
    today = date(2026, 12, 20)
    assert streak_days(["2026-12-18", "2026-12-19", "2026-12-20"], today) == 3
    assert streak_days(["2026-12-18", "2026-12-19"], today) == 2  # today not practised yet
    assert streak_days(["2026-12-17", "2026-12-18"], today) == 0
    assert streak_days(["2026-12-15", "2026-12-19", "2026-12-20"], today) == 2
    assert streak_days([], today) == 0


def test_pick_sentences_covers_targets_in_turn_and_prefers_less_practised() -> None:
    pool = [
        PoolSentence("I think three thin things.", ("θ", "ɪ", "θ", "θ", "θ"), "B1", "curated"),
        PoolSentence("Think about it.", ("θ", "ɪ"), "A2", "curated"),
        PoolSentence("The happy hat.", ("ð", "h", "æ", "h"), "B1", "claude"),
        PoolSentence("A cat.", ("k", "æ", "t"), "A2", "curated"),
    ]
    picked = pick_sentences(pool, [["θ"], ["h"]], 3, {})
    assert [p.sentence.text for p in picked] == [
        "I think three thin things.",
        "The happy hat.",
        "Think about it.",
    ]
    assert picked[0].target_phonemes == ["θ"] and picked[1].target_phonemes == ["h"]

    rotated = pick_sentences(pool, [["θ"]], 1, {"I think three thin things.": 4})
    assert rotated[0].sentence.text == "Think about it."
    assert pick_sentences(pool, [["ʒ"]], 3, {}) == []
    assert len(pick_sentences(pool, [["θ"], ["h"]], 10, {})) == 3  # the pool is finite


def test_generated_sentences_are_kept_only_if_the_g2p_finds_a_target() -> None:
    generated = GeneratedDrillSet(
        sentences=[
            GeneratedSentence(text=" I  think three things. ", target_phonemes=["θ"], level="B1"),
            GeneratedSentence(text="The cat sat.", target_phonemes=["θ"], level="B1"),  # no θ
            GeneratedSentence(text="I think three things.", target_phonemes=["θ"], level="B1"),
            GeneratedSentence(text="Think thin.", target_phonemes=["h"], level="A2"),
            GeneratedSentence(text="think " * 20, target_phonemes=["θ"], level="B1"),  # too long
            GeneratedSentence(text="Already known three.", target_phonemes=["θ"], level="B1"),
        ]
    )
    checked = check_generated(
        generated, ["θ", "h"], "en-US", G2P, max_words=15, known_sentences=["already known  THREE."]
    )
    assert [(c.text, c.target_phonemes) for c in checked] == [
        ("I think three things.", ["θ"]),
        ("Think thin.", ["θ"]),  # Claude said h: the G2P's answer is stored
    ]
    prompt = generation_user_prompt([TargetSound(["θ"], "TH sorda", "think")], 4, ["Known."])
    assert '"sentences_wanted": 4' in prompt and "Known." in prompt and "θ" in prompt


# ---- endpoints ----------------------------------------------------------------------------

Api = Callable[..., tuple[TestClient, EngineContext]]


@pytest.fixture
def make_api(tmp_path: Path) -> Iterator[Api]:
    clients: list[TestClient] = []

    def build(
        llm: ScriptedLlm | None = None, api_key: str | None = KEY
    ) -> tuple[TestClient, EngineContext]:
        ctx = make_ctx(tmp_path, api_key=api_key, llm=lambda _key: llm or ScriptedLlm())
        ctx = EngineContext(**{**ctx.__dict__, "g2p": lambda: G2P})
        c = TestClient(create_app(ctx), headers={ctx.app_cfg.server.token_header: TOKEN})
        c.__enter__()
        clients.append(c)
        return c, ctx

    yield build
    for c in clients:
        c.__exit__(None, None, None)


def practise(ctx: EngineContext, times: int = 3, version: str | None = None) -> None:
    sid = ensure_drill_session(ctx.db, None, "en-US")
    for _ in range(times):
        words = [word_score(i, w, THINK[w.lower()]) for i, w in enumerate(["I", "think", "so"])]
        res = sentence_score("I think so", words)
        if version:
            res = res.model_copy(update={"scorer_version": version})
        save_attempt(ctx.db, sid, "I think so", None, res)


def test_weaknesses_of_an_empty_history(make_api: Api) -> None:
    api, _ = make_api()
    body = api.get("/analytics/weaknesses").json()
    assert body["overview"]["attempts"] == 0 and body["overview"]["mean_score"] is None
    assert body["overview"]["days"] == default_app_config().analytics.default_days
    assert body["sounds"] == [] and body["score_trend"] == [] and body["grammar"] == []
    assert api.get("/analytics/weaknesses", params={"days": 0}).status_code == 422


def test_weaknesses_report_the_weakest_sound_and_exclude_other_scorer_versions(
    make_api: Api,
) -> None:
    api, ctx = make_api()
    practise(ctx, times=3)
    practise(ctx, times=2, version="0.0.1-old")
    body = api.get("/analytics/weaknesses", params={"days": 7}).json()

    overview = body["overview"]
    assert (overview["attempts"], overview["excluded_attempts"]) == (3, 2)
    assert (overview["drill_attempts"], overview["conversation_turns"]) == (3, 0)
    assert overview["practice_days"] == 1 and overview["streak_days"] == 1
    worst = body["sounds"][0]
    assert worst["key"] == "th-voiceless" and worst["count"] == 3 and worst["error_rate"] == 1.0
    assert worst["confusions"] == [{"detected": "t", "count": 3}]
    assert worst["examples"] == ["think"]
    assert body["score_trend"][0]["attempts"] == 3
    assert body["fluency_trend"] == []  # fluency is computed on demand: none yet


def test_recovery_session_from_history_without_claude(make_api: Api) -> None:
    api, ctx = make_api(api_key=None)
    practise(ctx)
    body = api.post("/recovery-sessions", json={}).json()

    assert body["based_on"] == "history" and body["verified"] is True
    assert body["targets"][0]["key"] == "th-voiceless" and body["targets"][0]["mean_score"] == 10.0
    assert body["claude"]["reason"] == "no_api_key" and body["claude"]["message"]
    assert body["sentences"] and all(s["source"] == "curated" for s in body["sentences"])
    assert all(s["target_phonemes"] for s in body["sentences"])


def test_recovery_session_defaults_and_explicit_request(make_api: Api) -> None:
    api, _ = make_api(api_key=None)
    defaults = api.post("/recovery-sessions", json={"use_claude": False}).json()
    assert defaults["based_on"] == "defaults" and defaults["claude"] is None
    assert defaults["targets"] and defaults["targets"][0]["mean_score"] is None

    asked = api.post(
        "/recovery-sessions", json={"phonemes": ["h", "θ", "h"], "count": 2, "use_claude": False}
    ).json()
    assert asked["based_on"] == "request"
    assert [t["key"] for t in asked["targets"]] == ["h", "th-voiceless"]
    assert len(asked["sentences"]) <= 2


def test_recovery_session_adds_checked_sentences_from_claude(make_api: Api) -> None:
    llm = ScriptedLlm(
        {
            GeneratedDrillSet: GeneratedDrillSet(
                sentences=[
                    GeneratedSentence(
                        text="Three thin things think.", target_phonemes=["θ"], level="B1"
                    ),
                    GeneratedSentence(text="The cat sat.", target_phonemes=["θ"], level="B1"),
                ]
            )
        }
    )
    api, ctx = make_api(llm)
    body = api.post("/recovery-sessions", json={"phonemes": ["θ"], "count": 4}).json()

    assert body["claude"] is None
    assert body["sentences"][0] == {
        "text": "Three thin things think.",
        "target_phonemes": ["θ"],
        "level": "B1",
        "source": "claude",
    }
    assert "The cat sat." not in [s["text"] for s in body["sentences"]]
    assert llm.parse_calls[0]["model"] == "claude-sonnet-5-5"
    with ctx.db.session() as s:
        stored = s.exec(select(DrillSentence).where(DrillSentence.source == "claude")).all()
        calls = s.exec(select(LlmCall)).all()
    assert [row.text for row in stored] == ["Three thin things think."]
    assert [c.purpose for c in calls] == ["drill_generation"]

    listed = api.get("/drill/sentences").json()["generated_sentences"]
    assert [g["text"] for g in listed] == ["Three thin things think."]
    assert api.delete(f"/drill/sentences/{listed[0]['id']}").status_code == 204
    assert api.get("/drill/sentences").json()["generated_sentences"] == []


def test_drill_generate_reports_why_claude_is_unavailable(make_api: Api) -> None:
    api, _ = make_api(ScriptedLlm({GeneratedDrillSet: LlmError("offline")}))
    body = api.post("/drill/generate", json={"target_phonemes": ["θ"]}).json()
    assert (body["status"], body["unavailable"]["reason"], body["sentences"]) == (
        "unavailable",
        "offline",
        [],
    )
    assert api.post("/drill/generate", json={"target_phonemes": []}).status_code == 422


def test_days_are_the_users_local_days(make_api: Api) -> None:
    api, ctx = make_api()
    practise(ctx, times=1)
    # SQLite gives back naive UTC instants: half past eleven at night in UTC is already the next
    # day east of Greenwich, and the trend must say so.
    late = (datetime.now(UTC) - timedelta(days=1)).replace(hour=23, minute=30)
    with ctx.db.session() as s:
        attempt = s.exec(select(Attempt)).one()
        attempt.created_at = late
        s.add(attempt)
        s.commit()
    day = api.get("/analytics/weaknesses").json()["score_trend"][0]["day"]
    assert day == late.astimezone().date().isoformat()


def test_stored_instants_are_utc() -> None:
    naive = datetime(2026, 12, 19, 23, 30)
    assert as_utc(naive) == datetime(2026, 12, 19, 23, 30, tzinfo=UTC)
    assert (
        local_day(naive)
        == datetime(2026, 12, 19, 23, 30, tzinfo=UTC).astimezone().date().isoformat()
    )
