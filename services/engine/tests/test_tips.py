"""The offline articulation guide and the 'fix this first' list of the correction loop."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from engine.api.app import create_app
from engine.core.app_config import default_app_config
from engine.core.audio import encode_wav
from engine.core.config import default_scoring_config
from engine.core.drill_sentences import default_curated
from engine.phonetics.tips import advise, build_focus, default_tips, load_tips
from tests.conftest import TOKEN, make_ctx
from tests.fakes import SR, THINK, LexiconScorer, phone, tone, word_score

SCORING = default_scoring_config()
TIPS = default_tips()


def test_catalog_is_consistent_with_the_scorer_and_the_curated_sentences() -> None:
    ids = [t.id for t in TIPS.tip]
    assert len(ids) == len(set(ids))
    groups = {g.id for g in default_curated()}
    for tip in TIPS.tip:
        assert tip.expected and tip.title_it and tip.how_it and tip.practice_words
        assert tip.group_id is None or tip.group_id in groups, tip.id
        assert set(tip.accent_notes_it) <= {"en-US", "en-GB"}, tip.id
    # every sound the scorer weighs as critical for Italian speakers has a card
    for phoneme in SCORING.weights:
        assert TIPS.for_expected(phoneme) is not None, phoneme


def test_a_phoneme_cannot_be_in_two_cards(tmp_path: Path) -> None:
    card = """
[[tip]]
id = "{id}"
expected = ["θ"]
title_it = "t"
keyword = "think"
how_it = "h"
italian_trap_it = "x"
check_it = "c"
minimal_pairs = []
practice_words = ["think"]
"""
    path = tmp_path / "tips.toml"
    path.write_text(
        'insertion = []\n[fallback]\nsubstitution="s"\ndeletion="d"\ninsertion="i"\nweak="w"\n'
        + card.format(id="a")
        + card.format(id="b"),
        encoding="utf-8",
    )
    with pytest.raises(ValueError, match="two tips"):
        load_tips(path)


def test_advice_is_as_specific_as_the_finding() -> None:
    th = TIPS.for_expected("θ")
    assert th is not None
    confused = advise(TIPS, "θ", "t", "substitution", "en-US")
    assert confused.tip_id == th.id and confused.keyword == th.keyword
    assert confused.advice_it == next(c.note_it for c in th.confusion if "t" in c.detected)

    generic = advise(TIPS, "θ", "ʒ", "substitution", "en-US")  # no note for this confusion
    assert generic.advice_it.startswith(th.how_it)

    dropped = advise(TIPS, "h", None, "deletion", "en-US")
    h = TIPS.for_expected("h")
    assert h is not None and dropped.tip_id == h.id
    assert dropped.advice_it.startswith(h.deletion_note_it or TIPS.fallback.deletion)

    added = advise(TIPS, None, "ə", "insertion", "en-US")
    assert added.tip_id == "epenthesis"

    unknown = advise(TIPS, "ʔ", "t", "substitution", "en-US")  # no card: generic text
    assert unknown.tip_id is None and unknown.advice_it == TIPS.fallback.substitution
    assert advise(TIPS, None, "ʔ", "insertion", "en-GB").advice_it == TIPS.fallback.insertion


def test_accent_notes_are_added_for_that_accent_only() -> None:
    tip = next(t for t in TIPS.tip if t.accent_notes_it)
    accent = next(iter(tip.accent_notes_it))
    other = "en-GB" if accent == "en-US" else "en-US"
    with_note = advise(TIPS, tip.expected[0], None, "none", accent)  # pyright: ignore[reportArgumentType]
    assert with_note.advice_it.endswith(tip.accent_notes_it[accent])
    if other not in tip.accent_notes_it:
        assert advise(TIPS, tip.expected[0], None, "none", other).advice_it == tip.how_it


def test_focus_ranks_by_points_lost_one_per_word_and_per_card() -> None:
    words = [
        word_score(0, "I", THINK["i"]),
        word_score(1, "think", THINK["think"]),
        word_score(
            2,
            "three",
            [phone("θ", "t", 20.0, "substitution"), phone("ɹ", "ɹ", 60.0), phone("iː", "iː", 90.0)],
        ),
        word_score(
            3, "happy", [phone("h", None, 5.0, "deletion"), phone("æ", "ɛ", 55.0, "substitution")]
        ),
    ]
    focus = build_focus(words, SCORING, TIPS, "en-US", limit=3)

    # h (5) and θ (10) weigh the same: the lower score comes first, then the other card
    assert [(f.word, f.expected) for f in focus][:2] == [("happy", "h"), ("think", "θ")]
    # "three" has the same θ card as "think": its next weakest sound is offered instead
    assert [(f.word, f.expected) for f in focus][2] == ("three", "ɹ")
    assert len({f.word_idx for f in focus}) == len(focus) == 3
    assert all(f.advice_it and f.title_it for f in focus)
    assert build_focus(words, SCORING, TIPS, "en-US", limit=1)[0].word == "happy"
    assert build_focus([words[0]], SCORING, TIPS, "en-US", limit=3) == []  # green word: nothing


def test_attempt_answers_with_focus_progress_and_mastery(tmp_path: Path) -> None:
    clean = {"think": [phone("θ", "θ", 96.0), phone("ɪ", "ɪ", 95.0)]}
    scorer = LexiconScorer(THINK)
    ctx = make_ctx(tmp_path, loaders={"scorer": lambda: scorer}, downloaded=True)
    ctx.models.load("scorer").result(timeout=5)
    streak = default_app_config().drill.mastery_streak

    def attempt(api: TestClient, session_id: int | None = None) -> dict[str, object]:
        data = {"target_text": "I think so"} | (
            {"session_id": str(session_id)} if session_id else {}
        )
        r = api.post(
            "/drill/attempts",
            files={"audio": ("take.wav", encode_wav(tone(1.0), SR), "audio/wav")},
            data=data,
        )
        assert r.status_code == 200, r.text
        return r.json()

    with TestClient(create_app(ctx), headers={"X-Engine-Token": TOKEN}) as api:
        first = attempt(api)
        assert first["previous_overall_score"] is None and first["previous_word_scores"] is None
        assert first["best_previous_score"] is None
        assert first["result"]["words"][1]["color"] == "red"  # pyright: ignore[reportIndexIssue, reportArgumentType, reportCallIssue]
        assert (first["green_streak"], first["mastered"]) == (0, False)
        focus = first["focus"]
        assert isinstance(focus, list) and focus[0]["word"] == "think"
        assert focus[0]["expected"] == "θ" and focus[0]["tip_id"] == "th-voiceless"

        scorer.lexicon = clean  # the learner fixed it
        sid = first["session_id"]
        assert isinstance(sid, int)
        second = attempt(api, sid)
        assert second["previous_overall_score"] == pytest.approx(first["result"]["overall_score"])  # pyright: ignore[reportIndexIssue, reportArgumentType, reportCallIssue]
        assert second["previous_word_scores"] == pytest.approx(
            [w["score"] for w in first["result"]["words"]]  # pyright: ignore[reportIndexIssue, reportArgumentType, reportCallIssue, reportUnknownVariableType]
        )
        assert second["focus"] == [] and second["green_streak"] == 1

        last = second
        for _ in range(streak - 1):
            last = attempt(api, sid)
        assert last["green_streak"] == streak and last["mastered"] is True
        assert last["best_previous_score"] == pytest.approx(second["result"]["overall_score"])  # pyright: ignore[reportIndexIssue, reportArgumentType, reportCallIssue]


def test_guide_endpoint_lists_every_card(client: TestClient) -> None:
    body = client.get("/phonetics/guide").json()
    assert [t["id"] for t in body["tips"]] == [t.id for t in TIPS.tip]
    assert {i["id"] for i in body["insertions"]} == {i.id for i in TIPS.insertion}
    assert body["tips"][0]["minimal_pairs"] is not None
