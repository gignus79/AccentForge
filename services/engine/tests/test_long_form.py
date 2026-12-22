"""Scoring of long conversation turns in pieces."""

from __future__ import annotations

import pytest

from engine.core.audio import Wave
from engine.core.config import Accent, default_scoring_config
from engine.phonetics.long_form import plan_segments, score_long
from engine.phonetics.results import SentenceScore
from tests.fakes import SR, THINK, VERSION, LexiconScorer, timed, tone

CFG = default_scoring_config()


def test_short_turn_is_one_segment() -> None:
    assert plan_segments(timed("I think so"), max_words=12, split_gap_ms=250) == [(0, 3)]
    assert plan_segments([], max_words=12, split_gap_ms=250) == []


def test_segments_break_at_pauses_and_respect_the_limit() -> None:
    words = timed("one two three four | five six seven eight nine ten eleven | twelve")
    plan = plan_segments(words, max_words=6, split_gap_ms=250)
    assert plan[0] == (0, 4)  # the first pause is a boundary
    assert all(b - a <= 6 for a, b in plan)
    assert [a for a, _ in plan] == sorted(a for a, _ in plan)
    assert plan[0][0] == 0 and plan[-1][1] == len(words)
    assert all(plan[i][1] == plan[i + 1][0] for i in range(len(plan) - 1))  # no gap, no overlap


def test_short_phrases_are_merged_to_keep_context() -> None:
    words = timed("yes | I | think | so")
    assert plan_segments(words, max_words=12, split_gap_ms=250) == [(0, 4)]


@pytest.mark.parametrize("n", [1, 5, 12, 13, 24, 25, 61])
def test_every_word_is_in_exactly_one_segment(n: int) -> None:
    plan = plan_segments(timed(" ".join(["word"] * n)), max_words=12, split_gap_ms=250)
    covered = [i for a, b in plan for i in range(a, b)]
    assert covered == list(range(n))
    assert all(1 <= b - a <= 12 for a, b in plan)


def test_long_turn_is_scored_in_pieces_on_one_timeline() -> None:
    words = timed("I think so | I think so I think so I think so I think so")
    wav = tone(words[-1].end_ms / 1000 + 0.3)
    scorer = LexiconScorer(THINK)
    res = score_long(scorer, wav, words, "en-GB", CFG, max_words=6, split_gap_ms=250, pad_ms=150)

    assert len(scorer.calls) == 3 and scorer.calls[0][0] == "I think so"
    assert [w.word for w in res.words] == [w.word for w in words]
    assert [w.idx for w in res.words] == list(range(len(words)))
    expected = [p.idx for w in res.words for p in w.phonemes]
    assert expected == list(range(len(expected)))  # phoneme indices run over the whole turn
    assert res.scorer_version == VERSION and res.accent == "en-GB"
    assert res.text == "I think so I think so I think so I think so I think so"
    assert res.duration_ms == round(len(wav) / SR * 1000)
    assert res.overall_score == pytest.approx(
        sum(w.score for w in res.words) / len(res.words), abs=0.05
    )

    # timestamps of a later piece are shifted to the timeline of the whole recording
    second_piece_first_word = res.words[3]
    assert second_piece_first_word.start_ms is not None
    assert second_piece_first_word.start_ms >= words[3].start_ms - 150
    # every piece is cut from the audio around its own words (padded), not the whole turn
    assert all(samples < len(wav) for _, samples in scorer.calls)


def test_a_piece_that_cannot_be_aligned_is_skipped() -> None:
    class Picky:
        def score(self, wav: Wave, text: str, accent: Accent) -> SentenceScore:
            if text.startswith("bad"):
                raise ValueError("audio too short for the expected phonemes")
            return LexiconScorer().score(wav, text, accent)

    words = timed("bad bad | good good")
    res = score_long(
        Picky(), tone(3.0), words, "en-US", CFG, max_words=2, split_gap_ms=250, pad_ms=100
    )
    assert [w.word for w in res.words] == ["good", "good"]
    assert [w.idx for w in res.words] == [0, 1]
