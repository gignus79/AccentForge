"""Levenshtein alignment over token sequences, returning the edit operations."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal

Op = Literal["match", "sub", "del", "ins"]


@dataclass(frozen=True)
class Edit:
    op: Op
    a_idx: int | None  # index in reference sequence (None for insertions)
    b_idx: int | None  # index in hypothesis sequence (None for deletions)


def distance(a: Sequence[str], b: Sequence[str]) -> int:
    prev = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        cur = [i] + [0] * len(b)
        for j in range(1, len(b) + 1):
            cost = 0 if a[i - 1] == b[j - 1] else 1
            cur[j] = min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost)
        prev = cur
    return prev[len(b)]


def align(a: Sequence[str], b: Sequence[str]) -> list[Edit]:
    """Align reference ``a`` to hypothesis ``b``. Ties prefer match/sub over ins/del."""
    n, m = len(a), len(b)
    d = [[0] * (m + 1) for _ in range(n + 1)]
    for i in range(n + 1):
        d[i][0] = i
    for j in range(m + 1):
        d[0][j] = j
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            cost = 0 if a[i - 1] == b[j - 1] else 1
            d[i][j] = min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
    edits: list[Edit] = []
    i, j = n, m
    while i > 0 or j > 0:
        if i > 0 and j > 0:
            cost = 0 if a[i - 1] == b[j - 1] else 1
            if d[i][j] == d[i - 1][j - 1] + cost:
                edits.append(Edit("match" if cost == 0 else "sub", i - 1, j - 1))
                i, j = i - 1, j - 1
                continue
        if i > 0 and d[i][j] == d[i - 1][j] + 1:
            edits.append(Edit("del", i - 1, None))
            i -= 1
        else:
            edits.append(Edit("ins", None, j - 1))
            j -= 1
    edits.reverse()
    return edits
