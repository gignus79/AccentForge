"""CTC utilities: forced alignment, batched sequence log-likelihoods, greedy decoding."""

from __future__ import annotations

import itertools
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

import numpy as np
import numpy.typing as npt
import torch
import torch.nn.functional as tnf
import torchaudio.functional as taf  # pyright: ignore[reportMissingTypeStubs]

_LL_CHUNK = 384


class AlignmentError(ValueError):
    """Audio too short (or otherwise incompatible) for the expected phoneme sequence."""


@dataclass(frozen=True)
class Span:
    token: int
    start: int  # first frame (inclusive)
    end: int  # last frame (exclusive)


def min_frames(targets: Sequence[int]) -> int:
    repeats = sum(1 for a, b in itertools.pairwise(targets) if a == b)
    return len(targets) + repeats


def forced_align(emissions: torch.Tensor, targets: Sequence[int], blank: int) -> list[Span]:
    """One span per target token, in order."""
    if not targets:
        return []
    if emissions.shape[0] < min_frames(targets):
        raise AlignmentError("audio too short for the expected text")
    tgt = torch.tensor([list(targets)], dtype=torch.int32)
    labels_any, scores_any = taf.forced_align(emissions[None], tgt, blank=blank)  # pyright: ignore[reportUnknownMemberType, reportUnknownVariableType]
    labels: torch.Tensor = labels_any[0]  # pyright: ignore[reportUnknownVariableType]
    scores: torch.Tensor = scores_any[0].exp()  # pyright: ignore[reportUnknownVariableType, reportUnknownMemberType]
    merged: list[Any] = taf.merge_tokens(labels, scores, blank=blank)  # pyright: ignore[reportUnknownMemberType, reportUnknownVariableType, reportUnknownArgumentType]
    spans = [Span(int(s.token), int(s.start), int(s.end)) for s in merged]
    if len(spans) != len(targets):
        raise AlignmentError(f"alignment produced {len(spans)} spans for {len(targets)} tokens")
    return spans


def sequence_logliks(
    emissions: torch.Tensor, seqs: Sequence[Sequence[int]], blank: int
) -> npt.NDArray[np.float64]:
    """log P(seq | audio) under CTC for each sequence (−inf if impossible)."""
    if not seqs:
        return np.zeros(0)
    cols = sorted({blank, *(t for s in seqs for t in s)})
    remap = {c: i for i, c in enumerate(cols)}
    em = emissions[:, cols]  # (T, V')
    frames = em.shape[0]
    out = np.empty(len(seqs), dtype=np.float64)
    for start in range(0, len(seqs), _LL_CHUNK):
        chunk = seqs[start : start + _LL_CHUNK]
        b = len(chunk)
        lengths = torch.tensor([len(s) for s in chunk], dtype=torch.long)
        flat = torch.tensor([remap[t] for s in chunk for t in s], dtype=torch.long)
        log_probs = em[:, None, :].expand(frames, b, em.shape[1]).contiguous()
        loss = tnf.ctc_loss(
            log_probs,
            flat,
            torch.full((b,), frames, dtype=torch.long),
            lengths,
            blank=remap[blank],
            reduction="none",
            zero_infinity=False,
        )
        out[start : start + b] = -loss.double().numpy()
    return out


def greedy_decode(emissions: torch.Tensor, blank: int) -> list[Span]:
    best: list[int] = [int(x) for x in emissions.argmax(dim=-1)]
    spans: list[Span] = []
    prev = blank
    for t, tok in enumerate(best):
        if tok != blank:
            if tok == prev and spans:
                last = spans[-1]
                spans[-1] = Span(last.token, last.start, t + 1)
            else:
                spans.append(Span(tok, t, t + 1))
        prev = tok
    return spans
