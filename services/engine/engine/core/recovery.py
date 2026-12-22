"""Choice of practice sentences for a set of target sounds (PRD §5.4): pure selection logic."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass


@dataclass(frozen=True)
class PoolSentence:
    text: str
    phonemes: tuple[str, ...]  # what the sentence contains (from the G2P when available)
    level: str | None
    source: str  # curated | claude


@dataclass(frozen=True)
class Picked:
    sentence: PoolSentence
    target_phonemes: list[str]  # targets found in the sentence


def pick_sentences(
    pool: Sequence[PoolSentence],
    targets: Sequence[Sequence[str]],
    count: int,
    attempts_per_text: Mapping[str, int],
) -> list[Picked]:
    """``count`` sentences covering the target sounds in turn.

    For each sound (one group of phonemes per entry of ``targets``) the best sentence is the one
    with most occurrences of it; among equals, the one practised least, so the material rotates.
    """
    all_targets = {p for group in targets for p in group}
    ranked: list[list[PoolSentence]] = []
    for group in targets:
        wanted = set(group)
        with_sound = [(sum(p in wanted for p in s.phonemes), s) for s in pool]
        with_sound = [(n, s) for n, s in with_sound if n > 0]
        with_sound.sort(key=lambda ns: (attempts_per_text.get(ns[1].text, 0), -ns[0], ns[1].text))
        ranked.append([s for _, s in with_sound])

    out: list[Picked] = []
    used: set[str] = set()
    cursors = [0] * len(ranked)
    while len(out) < count:
        progressed = False
        for i, sentences in enumerate(ranked):
            while cursors[i] < len(sentences) and sentences[cursors[i]].text in used:
                cursors[i] += 1
            if cursors[i] == len(sentences):
                continue
            s = sentences[cursors[i]]
            used.add(s.text)
            found = [p for p in dict.fromkeys(s.phonemes) if p in all_targets]
            out.append(Picked(sentence=s, target_phonemes=found))
            progressed = True
            if len(out) == count:
                break
        if not progressed:
            break
    return out
