"""Drill sentences for target sounds (PRD §5.2, §5.4): written by Claude, checked with the G2P.

Claude's claim about which sounds a sentence contains is never trusted: the sentence is kept
only if the G2P finds at least one target phoneme in it, and the stored targets are the ones the
G2P found.
"""

from __future__ import annotations

import json
from collections.abc import Sequence
from dataclasses import dataclass

from engine.core.config import Accent
from engine.llm.coaching import variety_name
from engine.llm.schemas import GeneratedDrillSet, Level
from engine.phonetics.g2p import G2P, tokenize_words

GENERATION_SYSTEM_PROMPT = """\
You write practice sentences for native Italian speakers who train English pronunciation.

For the target sounds you are given (espeak-style IPA, each with a key word), write natural, \
everyday English sentences that a learner would actually say, packed with those sounds.

Rules:
- Each sentence has between 5 and {max_words} words and contains at least two words with one \
of the target sounds. Vary the position of the sound (start, middle, end of the word).
- Use {accent_name} vocabulary and spelling.
- Level {level}: common words, simple grammar. No tongue twisters, no proper names that are \
hard to read, no numbers written as digits, no abbreviations.
- Every sentence is different from the examples the learner already has.
- target_phonemes lists the target sounds that the sentence really contains, copied exactly as \
given. level is the level of the sentence.
"""


@dataclass(frozen=True)
class TargetSound:
    phonemes: list[str]
    title: str  # human-readable name, e.g. "TH sorda /θ/ di think"
    keyword: str | None


@dataclass(frozen=True)
class CheckedSentence:
    text: str
    target_phonemes: list[str]  # targets the G2P actually found
    level: Level


def generation_system_prompt(accent: Accent, level: Level, max_words: int) -> str:
    return GENERATION_SYSTEM_PROMPT.format(
        max_words=max_words, accent_name=variety_name(accent), level=level
    )


def generation_user_prompt(
    targets: Sequence[TargetSound], count: int, known_sentences: Sequence[str]
) -> str:
    data = {
        "target_sounds": [
            {"phonemes": t.phonemes, "key_word": t.keyword, "name": t.title} for t in targets
        ],
        "sentences_wanted": count,
        "sentences_the_learner_already_has": list(known_sentences),
    }
    return "Request:\n" + json.dumps(data, ensure_ascii=False, indent=1)


def phonemes_in(text: str, accent: Accent, g2p: G2P) -> list[str]:
    return [p for w in g2p.phonemize(text, accent) for p in w.phones]


def check_generated(
    generated: GeneratedDrillSet,
    targets: Sequence[str],
    accent: Accent,
    g2p: G2P,
    max_words: int,
    known_sentences: Sequence[str],
) -> list[CheckedSentence]:
    """Sentences that are short enough, new, and really contain a target sound."""
    wanted = set(targets)
    known = {" ".join(k.lower().split()) for k in known_sentences}
    out: list[CheckedSentence] = []
    for s in generated.sentences:
        text = " ".join(s.text.split())
        key = text.lower()
        n_words = len(tokenize_words(text))
        if not 1 <= n_words <= max_words or key in known:
            continue
        found = [p for p in dict.fromkeys(phonemes_in(text, accent, g2p)) if p in wanted]
        if not found:
            continue
        known.add(key)
        out.append(CheckedSentence(text=text, target_phonemes=found, level=s.level))
    return out
