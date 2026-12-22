"""Drill coaching (PRD §4.2, §5.2): Claude explains the scorer's findings, it never judges audio.

Claude only sees text and numbers from the local scorer, and may only discuss the "candidate
issues" listed in the prompt. Its answer is checked afterwards against those candidates.
"""

from __future__ import annotations

import json
import re
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal

from engine.core.app_config import DrillFeedbackLlmConfig
from engine.core.config import Accent, ScoringConfig
from engine.db.attempts_repo import StoredAttempt
from engine.llm.client import FailureReason
from engine.llm.schemas import DrillFeedback, PhonemeIssue
from engine.phonetics.results import WordScore

NO_PHONEME = "∅"  # shown for the missing side of an insertion or a deletion

_ACCENT_NAMES: dict[Accent, str] = {"en-US": "General American", "en-GB": "Southern British"}
# Pronunciation model vs written variety: vocabulary and spelling follow the second.
_VARIETY_NAMES: dict[Accent, str] = {"en-US": "American English", "en-GB": "British English"}
_LANGUAGE_NAMES = {"it": "Italian", "en": "English"}

SYSTEM_PROMPT = """\
You are a pronunciation coach for native Italian speakers learning English.

You never hear the recording. Everything you know about the attempt comes from a local phonetic \
scorer, given to you as JSON: per-word scores (0-100, colored green/yellow/red) and a list of \
CANDIDATE ISSUES (expected phoneme vs the phoneme the scorer detected, in espeak-style IPA). \
The scorer can miss subtle vowel errors and can be wrong; do not add anything it did not report.

Rules:
- Discuss only problems listed in candidate_issues. Never invent errors and never comment on \
other words or sounds. If candidate_issues is empty, top_issues must be empty and the summary \
acknowledges a clean attempt.
- top_issues: at most 2, the ones that hurt intelligibility most. Copy word and expected_ipa \
exactly from the chosen candidate. detected_ipa is the candidate's detected phoneme, or null when \
the sound was dropped (deletion).
- tip_it: one concrete articulation instruction (tongue, lips, jaw, voicing, airflow, length), \
contrasted with the closest Italian sound when that helps. At most 25 words.
- summary_it: one short sentence. If previous_overall_score is given, say briefly whether the \
attempt improved.
- next_attempt_tip_it: one short sentence on what to focus on in the next attempt.
- Write every text field in {language}, plain text: no markdown, no lists, no emoji.
- Target accent: {accent_name}.
"""


@dataclass(frozen=True)
class Candidate:
    word: str
    expected: str
    detected: str | None
    error_type: str
    score: float


def _norm(word: str) -> str:
    return re.sub(r"[^\w']", "", word.lower())


def candidate_issues(stored: StoredAttempt, scoring: ScoringConfig, limit: int) -> list[Candidate]:
    """The weakest phonemes of non-green words: the only issues Claude may talk about."""
    out: list[Candidate] = []
    for w in stored.words:
        if scoring.color(w.row.score) == "green":
            continue
        for p in w.phonemes:
            if p.error_type == "none" and scoring.color(p.score) == "green":
                continue
            out.append(
                Candidate(
                    word=w.row.word,
                    expected=p.expected or NO_PHONEME,
                    detected=p.detected,
                    error_type=p.error_type,
                    score=round(p.score, 1),
                )
            )
    out.sort(key=lambda c: c.score)
    return out[:limit]


def candidates_from_words(
    words: Sequence[WordScore], scoring: ScoringConfig, limit: int
) -> list[Candidate]:
    """Same selection as ``candidate_issues``, on a result straight from the scorer."""
    out: list[Candidate] = []
    for w in words:
        if w.color == "green":
            continue
        for p in w.phonemes:
            if p.error_type == "none" and scoring.color(p.score) == "green":
                continue
            out.append(
                Candidate(
                    word=w.word,
                    expected=p.expected or NO_PHONEME,
                    detected=p.detected,
                    error_type=p.error_type,
                    score=round(p.score, 1),
                )
            )
    out.sort(key=lambda c: c.score)
    return out[:limit]


def accent_name(accent: Accent) -> str:
    return _ACCENT_NAMES[accent]


def variety_name(accent: Accent) -> str:
    return _VARIETY_NAMES[accent]


def language_name(language: Literal["it", "en"]) -> str:
    return _LANGUAGE_NAMES[language]


def system_prompt(accent: Accent, language: Literal["it", "en"]) -> str:
    return SYSTEM_PROMPT.format(
        language=_LANGUAGE_NAMES[language], accent_name=_ACCENT_NAMES[accent]
    )


def user_prompt(
    stored: StoredAttempt,
    scoring: ScoringConfig,
    candidates: list[Candidate],
    previous_overall_score: float | None,
) -> str:
    a = stored.attempt
    data = {
        "target_text": a.target_text,
        "overall_score": round(a.overall_score, 1),
        "previous_overall_score": (
            None if previous_overall_score is None else round(previous_overall_score, 1)
        ),
        "words": [
            {
                "word": w.row.word,
                "score": round(w.row.score, 1),
                "color": scoring.color(w.row.score),
            }
            for w in stored.words
        ],
        "candidate_issues": [
            {
                "word": c.word,
                "expected": c.expected,
                "detected": c.detected,
                "error_type": c.error_type,
                "score": c.score,
            }
            for c in candidates
        ],
    }
    return "Scorer data for this attempt:\n" + json.dumps(data, ensure_ascii=False, indent=1)


def clip_words(text: str, max_words: int) -> str:
    words = text.split()
    return text.strip() if len(words) <= max_words else " ".join(words[:max_words]) + "…"


def ground_issues(
    issues: Sequence[PhonemeIssue], candidates: Sequence[Candidate], max_issues: int, max_words: int
) -> list[PhonemeIssue]:
    """Keep only pronunciation issues that are in the scorer data; the scorer's phonemes win."""
    by_word: dict[str, list[Candidate]] = {}
    for c in candidates:
        by_word.setdefault(_norm(c.word), []).append(c)

    out: list[PhonemeIssue] = []
    seen: set[tuple[str, str]] = set()
    for issue in issues:
        if len(out) == max_issues:
            break
        options = by_word.get(_norm(issue.word))
        if not options:
            continue  # not in the data: invented, drop it
        match = next((c for c in options if c.expected == issue.expected_ipa.strip()), options[0])
        key = (_norm(match.word), match.expected)
        if key in seen:
            continue
        seen.add(key)
        out.append(
            PhonemeIssue(
                word=match.word,
                expected_ipa=match.expected,
                detected_ipa=match.detected,
                tip_it=clip_words(issue.tip_it, max_words),
            )
        )
    return out


def sanitize(
    fb: DrillFeedback, candidates: list[Candidate], cfg: DrillFeedbackLlmConfig
) -> DrillFeedback:
    """Keep only issues grounded in the scorer data; cap their number and length.

    When Claude names a candidate word but misquotes its phonemes, the scorer's values win.
    """
    return DrillFeedback(
        summary_it=clip_words(fb.summary_it, cfg.max_tip_words),
        top_issues=ground_issues(fb.top_issues, candidates, cfg.max_issues, cfg.max_tip_words),
        next_attempt_tip_it=clip_words(fb.next_attempt_tip_it, cfg.max_tip_words),
    )


# Shown in the UI in place of the coaching (PRD §4.6): the local scores stay valid.
UNAVAILABLE_MESSAGES: dict[FailureReason, str] = {
    "no_api_key": (
        "Coaching di Claude non attivo: aggiungi la chiave API Anthropic nelle Impostazioni. "
        "Colori e punteggi vengono dal motore locale e restano validi."
    ),
    "offline": (
        "Coaching non disponibile: Claude non è raggiungibile (sei offline?). "
        "Colori e punteggi locali restano validi."
    ),
    "auth_error": "La chiave API Anthropic non è valida o è stata revocata: controllala nelle Impostazioni.",
    "rate_limited": "Claude è momentaneamente sovraccarico o hai superato i limiti di richieste. Riprova tra poco.",
    "api_error": "Il servizio Claude ha restituito un errore. Riprova tra poco.",
    "refused": "Claude non ha prodotto un coaching per questo tentativo.",
    "spend_limit": (
        "Hai raggiunto il limite di spesa mensile per Claude impostato nelle Impostazioni. "
        "Colori e punteggi locali restano validi."
    ),
}
