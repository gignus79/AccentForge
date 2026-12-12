import math

import pytest
import torch

from engine.phonetics.align import (
    AlignmentError,
    forced_align,
    greedy_decode,
    min_frames,
    sequence_logliks,
)

BLANK = 0


def peaky(path: list[int], vocab: int = 5, p: float = 0.9) -> torch.Tensor:
    """Emissions where frame t strongly predicts path[t]."""
    em = torch.full((len(path), vocab), (1 - p) / (vocab - 1))
    for t, tok in enumerate(path):
        em[t, tok] = p
    return em.log()


def test_greedy_collapses_repeats_and_blanks() -> None:
    em = peaky([0, 1, 1, 0, 2, 0, 2, 3])
    assert [s.token for s in greedy_decode(em, BLANK)] == [1, 2, 2, 3]


def test_forced_align_spans_in_order() -> None:
    em = peaky([0, 1, 1, 0, 2, 2, 0, 3])
    spans = forced_align(em, [1, 2, 3], BLANK)
    assert [(s.token, s.start, s.end) for s in spans] == [(1, 1, 3), (2, 4, 6), (3, 7, 8)]


def test_forced_align_too_short() -> None:
    assert min_frames([1, 1, 2]) == 4
    with pytest.raises(AlignmentError):
        forced_align(peaky([1, 2]), [1, 1, 2], BLANK)


def test_sequence_logliks_prefer_true_sequence() -> None:
    em = peaky([0, 1, 1, 0, 2, 0, 3, 0])
    ll = sequence_logliks(em, [[1, 2, 3], [1, 4, 3], [1, 3], [1, 2, 3, 4, 4, 4, 4, 4]], BLANK)
    assert ll[0] > ll[1]
    assert ll[0] > ll[2]
    assert math.isinf(ll[3])  # needs more frames than available
