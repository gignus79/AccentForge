"""Grapheme-to-phoneme: text -> expected phonemes per word, for en-US or en-GB.

``G2P`` is the interface the rest of the engine depends on. ``EspeakG2P`` is the default
implementation (phonemizer + espeak-ng, GPL-3.0: see PRD §9, it may have to be replaced).

espeak joins some function words to their neighbour ("in the" -> ``ɪnðə``), which would break
word boundaries. Phonemizing word by word keeps the boundaries but loses connected-speech weak
forms ("to" -> ``tuː`` instead of ``tə``). We do both: the sentence-level output gives the
phones, the word-level output tells us how to split merged groups back into words.
"""

from __future__ import annotations

import re
from collections.abc import Sequence, Set
from dataclasses import dataclass, field
from typing import Protocol

from engine.core.config import Accent
from engine.phonetics import levenshtein
from engine.phonetics.normalize import normalize_phones

_WORD_RE = re.compile(r"[A-Za-z0-9]+(?:['’][A-Za-z]+)*")
_ESPEAK_LANG: dict[Accent, str] = {"en-US": "en-us", "en-GB": "en-gb"}
_MAX_WORDS_PER_GROUP = 4
_MAX_GROUPS_PER_WORD = 3


@dataclass(frozen=True)
class WordPhones:
    word: str
    phones: list[str] = field(default_factory=lambda: [])


class G2P(Protocol):
    def phonemize(self, text: str, accent: Accent) -> list[WordPhones]: ...


def tokenize_words(text: str) -> list[str]:
    return [m.group(0).replace("’", "'") for m in _WORD_RE.finditer(text)]


def _split_groups(raw: str) -> list[list[str]]:
    return [g.split() for g in raw.split("|") if g.strip()]


def _assign_groups(
    iso: Sequence[Sequence[str]], groups: Sequence[Sequence[str]]
) -> list[list[str]]:
    """Distribute sentence-level espeak groups over words, guided by isolated pronunciations."""
    n, g = len(iso), len(groups)
    inf = float("inf")
    cost = [[inf] * (g + 1) for _ in range(n + 1)]
    back: list[list[tuple[int, int] | None]] = [[None] * (g + 1) for _ in range(n + 1)]
    cost[0][0] = 0.0
    for i in range(n + 1):
        for j in range(g + 1):
            if cost[i][j] == inf:
                continue
            # k words -> 1 group
            for k in range(1, _MAX_WORDS_PER_GROUP + 1):
                if i + k > n or j + 1 > g:
                    break
                ref = [p for w in iso[i : i + k] for p in w]
                c = cost[i][j] + levenshtein.distance(ref, groups[j])
                if c < cost[i + k][j + 1]:
                    cost[i + k][j + 1] = c
                    back[i + k][j + 1] = (i, j)
            # 1 word -> k groups (k >= 2; e.g. numbers)
            for k in range(2, _MAX_GROUPS_PER_WORD + 1):
                if i + 1 > n or j + k > g:
                    break
                hyp = [p for grp in groups[j : j + k] for p in grp]
                c = cost[i][j] + levenshtein.distance(iso[i], hyp)
                if c < cost[i + 1][j + k]:
                    cost[i + 1][j + k] = c
                    back[i + 1][j + k] = (i, j)
    if cost[n][g] == inf:
        return [list(w) for w in iso]

    out: list[list[str]] = [[] for _ in range(n)]
    i, j = n, g
    while i > 0:
        prev = back[i][j]
        assert prev is not None
        pi, pj = prev
        hyp = [p for grp in groups[pj:j] for p in grp]
        if i - pi == 1:
            out[pi] = hyp
        else:
            owner = [wi for wi in range(pi, i) for _ in iso[wi]]
            ref = [p for w in iso[pi:i] for p in w]
            last_owner = pi
            for e in levenshtein.align(ref, hyp):
                if e.a_idx is not None:
                    last_owner = owner[e.a_idx]
                if e.b_idx is not None:
                    out[last_owner].append(hyp[e.b_idx])
        i, j = pi, pj
    # Guard: if a word ended up far from its isolated pronunciation the split went wrong
    # (typically numbers read differently in context): fall back to the isolated form.
    for wi, ph in enumerate(out):
        if levenshtein.distance(iso[wi], ph) > max(2, len(iso[wi]) // 2):
            out[wi] = list(iso[wi])
    return out


class EspeakG2P:
    """espeak-ng backed G2P, normalized onto the acoustic model vocabulary."""

    def __init__(self, vocab: Set[str]) -> None:
        self._vocab = vocab
        self._backends: dict[Accent, object] = {}

    def _phonemize_raw(self, items: list[str], accent: Accent) -> list[str]:
        from phonemizer.backend import EspeakBackend  # pyright: ignore[reportMissingTypeStubs]
        from phonemizer.separator import Separator  # pyright: ignore[reportMissingTypeStubs]

        backend = self._backends.get(accent)
        if backend is None:
            backend = EspeakBackend(
                _ESPEAK_LANG[accent],
                preserve_punctuation=False,
                with_stress=False,
                language_switch="remove-flags",
            )
            self._backends[accent] = backend
        assert isinstance(backend, EspeakBackend)
        sep = Separator(phone=" ", word=" | ", syllable="")
        result: list[str] = backend.phonemize(items, separator=sep, strip=True, njobs=1)  # pyright: ignore[reportUnknownMemberType]
        return result

    def phonemize(self, text: str, accent: Accent) -> list[WordPhones]:
        words = tokenize_words(text)
        if not words:
            return []
        iso_raw = self._phonemize_raw(words, accent)
        iso = [[p for grp in _split_groups(r) for p in grp] for r in iso_raw]
        sentence = _split_groups(self._phonemize_raw([" ".join(words)], accent)[0])
        per_word = sentence if len(sentence) == len(words) else _assign_groups(iso, sentence)
        return [
            WordPhones(word=w, phones=normalize_phones(ph, self._vocab))
            for w, ph in zip(words, per_word, strict=True)
        ]
