"""Map espeak phone symbols onto the acoustic model's token vocabulary.

The wav2vec2 espeak model already uses espeak-style multi-character tokens (diphthongs,
affricates, r-coloured vowels such as ``aɪ``, ``tʃ``, ``ɑːɹ``), so the mapping is mostly the
identity. This module handles the leftovers: stress/tie marks, ASCII look-alikes, length marks
the vocabulary lacks, and compound symbols that must be split.
"""

from __future__ import annotations

import logging
from collections.abc import Iterable, Set

log = logging.getLogger(__name__)

NORMALIZE_VERSION = "1"

_STRIP_CHARS = "ˈˌ͡‿-"  # stress, tie bars, linking marks
_REPLACEMENTS: dict[str, str] = {
    "g": "ɡ",  # ASCII g -> IPA script g (U+0261)
    "r": "ɹ",  # espeak English never means a trill; the model's 'r' is the trill
    "ɝ": "ɜː",
    "ɫ": "l",
    "ʧ": "tʃ",
    "ʤ": "dʒ",
    ":": "ː",
}


def _clean(phone: str) -> str:
    for ch in _STRIP_CHARS:
        phone = phone.replace(ch, "")
    return _REPLACEMENTS.get(phone, phone)


def _greedy_split(phone: str, vocab: Set[str]) -> list[str] | None:
    """Split ``phone`` into the fewest vocab tokens (longest-prefix first). None if impossible."""
    out: list[str] = []
    i = 0
    while i < len(phone):
        for j in range(len(phone), i, -1):
            piece = phone[i:j]
            if piece in vocab:
                out.append(piece)
                i = j
                break
            mapped = _REPLACEMENTS.get(piece)
            if mapped is not None and mapped in vocab:
                out.append(mapped)
                i = j
                break
        else:
            if phone[i] == "ː":  # stray length mark: drop it
                i += 1
                continue
            return None
    return out


def normalize_phone(phone: str, vocab: Set[str]) -> list[str]:
    """Return the vocab tokens for a single espeak phone (possibly empty if unmappable)."""
    p = _clean(phone)
    if not p:
        return []
    if p in vocab:
        return [p]
    unlengthened = p.replace("ː", "")
    if unlengthened in vocab:
        return [unlengthened]
    split = _greedy_split(p, vocab)
    if split is not None:
        return split
    log.warning("unmappable phone %r dropped", phone)
    return []


def normalize_phones(phones: Iterable[str], vocab: Set[str]) -> list[str]:
    out: list[str] = []
    for ph in phones:
        out.extend(normalize_phone(ph, vocab))
    return out
