"""Conversation / roleplay prompts and post-checks (PRD §4.3, §5.3).

Two independent calls per user turn: the in-role reply (fast model, streamed and spoken sentence
by sentence) and the correction drawer (coach model, structured). As in the drill, Claude never
hears audio: pronunciation remarks may only come from the scorer's candidate issues.
"""

from __future__ import annotations

import json
import re
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal

from engine.core.app_config import SessionSummaryLlmConfig, TurnAnalysisLlmConfig
from engine.core.config import Accent
from engine.fluency.metrics import FluencyMetrics
from engine.llm.client import ChatMessage
from engine.llm.coaching import Candidate, clip_words, ground_issues, language_name, variety_name
from engine.llm.schemas import (
    ConversationTurnAnalysis,
    GrammarIssue,
    SessionSummary,
    SummaryPoint,
)

_ACCENT_EXAMPLES: dict[Accent, str] = {
    "en-US": "apartment, elevator, vacation, color",
    "en-GB": "flat, lift, holiday, colour",
}

REPLY_SYSTEM_PROMPT = """\
You are the conversation partner in a spoken English role-play with a native Italian speaker \
who is practising English (level {level}).

YOUR ROLE
{persona}

THE SCENE
{goal}{custom}

HOW YOU SPEAK
- Stay in character for the whole conversation. Never say that you are an AI or a tutor, and \
never mention that this is an exercise.
- Your words are read aloud by a text-to-speech voice. Write only what is spoken: no markdown, \
no lists, no emoji, no stage directions, nothing in brackets or asterisks.
- Keep every turn short: one to three sentences. Most turns end with a question or a prompt \
that hands the turn back to the learner.
- Use {accent_name} vocabulary and spelling (for example: {accent_examples}).
- Speak natural everyday English suited to level {level}. If the learner seems lost, rephrase \
more simply instead of repeating.
- Never correct or comment on the learner's English: a separate coach does that. If something \
is unclear, react as a real person would and ask what they meant.
- The learner's turns come from speech recognition and may contain small transcription \
mistakes: go with the most sensible reading.
- If the learner switches to Italian or asks for help, answer briefly in simple English, still \
in character.
"""

# First message of every conversation: the API needs a user turn before the partner's opening.
OPENING_CUE = "(The scene begins. Greet me and open the conversation.)"

HISTORY_SUMMARY_SYSTEM_PROMPT = """\
You keep notes for an actor in a role-play. Summarise the conversation so far in at most 120 \
words of plain English prose: who the two people are, what has been said and decided, what was \
already asked, and where the conversation stands now. Facts only, no commentary on the \
learner's English, no markdown.
"""

ANALYSIS_SYSTEM_PROMPT = """\
You are an English coach for native Italian speakers. You review ONE spoken turn of a learner \
in a role-play, from its transcript.

You never hear the recording. What you know about pronunciation comes only from a local phonetic \
scorer, given as CANDIDATE ISSUES (expected phoneme vs the phoneme the scorer detected, in \
espeak-style IPA). The scorer can be wrong; do not add anything it did not report.

Fill the fields like this:
- issues: real grammar or word-choice mistakes in learner_turn (tense, preposition, article, \
word order, false friend, calque from Italian, vocabulary). At most {max_issues}, most important \
first. `span` must be copied EXACTLY from learner_turn, as one contiguous piece. `correction` is \
the corrected piece in English. Do not flag speech-recognition artefacts, punctuation or \
capitalisation, fillers, contractions, or anything that is acceptable in spoken English. If the \
turn is correct, issues is empty.
- explanation_it: one short sentence saying why, contrasted with Italian when that helps.
- natural_version: how a native speaker would say the same thing in {accent_name}, with the same \
meaning and register and a similar length. If the turn is already natural, repeat it unchanged.
- pronunciation_focus: at most {max_pronunciation}, chosen only from candidate_issues. Copy word \
and expected_ipa exactly; detected_ipa is the candidate's detected phoneme, or null for a dropped \
sound. tip_it is one concrete articulation instruction (tongue, lips, jaw, voicing, airflow), at \
most 25 words. If candidate_issues is empty, pronunciation_focus is empty.
- Write explanation_it and tip_it in {language}, as plain text without markdown or emoji. \
`correction` and `natural_version` are always in English.
"""

SUMMARY_SYSTEM_PROMPT = """\
You are an English coach for native Italian speakers. A role-play conversation has just ended \
and you receive statistics about the learner's turns: grammar and vocabulary corrections, the \
weakest sounds according to a local phonetic scorer, and fluency figures.

Write a short, honest and encouraging wrap-up, based only on the data you are given:
- overview_it: one or two sentences on how the conversation went.
- points: the {max_points} most useful things to work on next (fewer if the data shows fewer). \
Each has title_it (at most 6 words) and detail_it (at most 35 words, with one concrete example \
taken from the data: a corrected phrase, a word, a number).
- When weak_sounds is not empty, one point is about pronunciation and names the sound with one \
of its example words. Never invent mistakes that are not in the data.
- Write everything in {language}, as plain text without markdown or emoji.
"""


def reply_system_prompt(
    *, persona: str, goal: str, level: str, accent: Accent, custom_prompt: str | None
) -> str:
    custom = (
        f"\n\nThe learner described the situation like this (it may be in Italian):\n{custom_prompt}"
        if custom_prompt
        else ""
    )
    return REPLY_SYSTEM_PROMPT.format(
        level=level,
        persona=persona,
        goal=goal,
        custom=custom,
        accent_name=variety_name(accent),
        accent_examples=_ACCENT_EXAMPLES[accent],
    )


@dataclass(frozen=True)
class Turn:
    role: Literal["user", "assistant"]
    text: str


def build_messages(turns: Sequence[Turn], summary: str | None = None) -> list[ChatMessage]:
    """Chat history for the API: starts with a user message and strictly alternates.

    The conversation opens with the partner's line, so a cue is put in front of it. When older
    turns were summarised, the summary rides along in that first message. Consecutive turns of
    the same role (a reply that failed, for instance) are merged.
    """
    first = OPENING_CUE
    if summary:
        first = f"(Earlier in this conversation: {summary})"
    out: list[ChatMessage] = [ChatMessage("user", first)]
    for t in turns:
        text = t.text.strip()
        if not text:
            continue
        if out[-1].role == t.role:
            out[-1] = ChatMessage(t.role, f"{out[-1].text}\n{text}")
        else:
            out.append(ChatMessage(t.role, text))
    if out[-1].role != "user":  # the model must answer a user turn
        out.append(ChatMessage("user", "(Please continue.)"))
    return out


def history_summary_messages(turns: Sequence[Turn], previous: str | None) -> list[ChatMessage]:
    lines = [f"{'Partner' if t.role == 'assistant' else 'Learner'}: {t.text}" for t in turns]
    head = f"Notes so far: {previous}\n\n" if previous else ""
    return [ChatMessage("user", f"{head}Conversation to summarise:\n" + "\n".join(lines))]


# ---- streamed reply -> sentences for TTS -------------------------------------------------

_SENTENCE_END = re.compile(r"[.!?…]+[\"')\]]*\s+")
_UNSPOKEN = re.compile(r"\*+|_{2,}|`+|#+\s|\[[^\]]*\]|\([^)]*\)")


def speakable(text: str) -> str:
    """Strip what a TTS voice should not read (markdown marks, stage directions in brackets)."""
    return " ".join(_UNSPOKEN.sub(" ", text).split())


class SentenceSplitter:
    """Cuts a stream of text deltas into sentences as soon as each one is complete."""

    def __init__(self, min_chars: int) -> None:
        self._min = min_chars
        self._buf = ""

    def feed(self, delta: str) -> list[str]:
        self._buf += delta
        out: list[str] = []
        start = 0
        for m in _SENTENCE_END.finditer(self._buf):
            piece = self._buf[start : m.end()].strip()
            if len(piece) < self._min:
                continue  # too short to stand alone ("Sure!"): keep it with the next sentence
            out.append(piece)
            start = m.end()
        self._buf = self._buf[start:]
        return out

    def flush(self) -> list[str]:
        rest, self._buf = self._buf.strip(), ""
        return [rest] if rest else []


# ---- correction drawer --------------------------------------------------------------------


def analysis_system_prompt(
    accent: Accent, language: Literal["it", "en"], cfg: TurnAnalysisLlmConfig
) -> str:
    return ANALYSIS_SYSTEM_PROMPT.format(
        max_issues=cfg.max_issues,
        max_pronunciation=cfg.max_pronunciation,
        accent_name=variety_name(accent),
        language=language_name(language),
    )


def analysis_user_prompt(
    learner_turn: str, partner_said: str | None, candidates: Sequence[Candidate]
) -> str:
    data = {
        "partner_said": partner_said,
        "learner_turn": learner_turn,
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
    return "Turn to review:\n" + json.dumps(data, ensure_ascii=False, indent=1)


def _squash(text: str) -> str:
    return " ".join(text.lower().replace("’", "'").split())


def sanitize_analysis(
    analysis: ConversationTurnAnalysis,
    learner_turn: str,
    candidates: Sequence[Candidate],
    cfg: TurnAnalysisLlmConfig,
) -> ConversationTurnAnalysis:
    """Drop corrections of text the learner did not say and pronunciation remarks the scorer did
    not make; cap numbers and lengths (truncate, never fail)."""
    said = _squash(learner_turn)
    issues: list[GrammarIssue] = []
    seen: set[str] = set()
    for issue in analysis.issues:
        span = issue.span.strip().strip("\"'")
        key = _squash(span)
        if not key or key not in said or key in seen:
            continue
        if _squash(issue.correction) == key:
            continue  # nothing to correct
        seen.add(key)
        issues.append(
            GrammarIssue(
                span=span,
                category=issue.category,
                correction=issue.correction.strip(),
                explanation_it=clip_words(issue.explanation_it, cfg.max_words),
            )
        )
        if len(issues) == cfg.max_issues:
            break
    natural = " ".join(analysis.natural_version.split()) or learner_turn
    return ConversationTurnAnalysis(
        issues=issues,
        natural_version=natural,
        pronunciation_focus=ground_issues(
            analysis.pronunciation_focus, candidates, cfg.max_pronunciation, cfg.max_words
        ),
    )


# ---- end-of-session summary -------------------------------------------------------------


@dataclass(frozen=True)
class WeakSound:
    title_it: str
    phonemes: list[str]
    mean_score: float
    count: int
    examples: list[str]


@dataclass(frozen=True)
class SessionStats:
    scenario_title: str
    user_turns: int
    corrections: list[GrammarIssue]
    weak_sounds: list[WeakSound]
    fluency: list[FluencyMetrics]
    mean_pronunciation: float | None


def _mean(values: Sequence[float]) -> float | None:
    return round(sum(values) / len(values), 1) if values else None


def summary_system_prompt(language: Literal["it", "en"], cfg: SessionSummaryLlmConfig) -> str:
    return SUMMARY_SYSTEM_PROMPT.format(max_points=cfg.max_points, language=language_name(language))


def summary_user_prompt(stats: SessionStats) -> str:
    by_category: dict[str, int] = {}
    for c in stats.corrections:
        by_category[c.category] = by_category.get(c.category, 0) + 1
    data = {
        "scenario": stats.scenario_title,
        "learner_turns": stats.user_turns,
        "mean_pronunciation_score": stats.mean_pronunciation,
        "corrections_by_category": by_category,
        "corrections": [
            {"said": c.span, "better": c.correction, "category": c.category}
            for c in stats.corrections
        ],
        "weak_sounds": [
            {
                "sound": w.title_it,
                "mean_score": w.mean_score,
                "times_heard": w.count,
                "example_words": w.examples,
            }
            for w in stats.weak_sounds
        ],
        "fluency": {
            "words_per_minute": _mean([f.wpm for f in stats.fluency]),
            "pauses_per_turn": _mean([float(f.pause_count) for f in stats.fluency]),
            "fillers_per_turn": _mean([float(f.filler_count) for f in stats.fluency]),
            "repetitions_per_turn": _mean([float(f.repetition_count) for f in stats.fluency]),
        },
    }
    return "Statistics of the conversation:\n" + json.dumps(data, ensure_ascii=False, indent=1)


def sanitize_summary(summary: SessionSummary, cfg: SessionSummaryLlmConfig) -> SessionSummary:
    points = [
        SummaryPoint(
            title_it=clip_words(p.title_it, cfg.max_words),
            detail_it=clip_words(p.detail_it, cfg.max_words),
        )
        for p in summary.points
        if p.title_it.strip() and p.detail_it.strip()
    ]
    return SessionSummary(
        overview_it=clip_words(summary.overview_it, cfg.max_words * 2),
        points=points[: cfg.max_points],
    )


_CATEGORY_IT = {
    "tense": "Tempi verbali",
    "preposition": "Preposizioni",
    "article": "Articoli",
    "word_order": "Ordine delle parole",
    "false_friend": "Falsi amici",
    "calque": "Calchi dall'italiano",
    "vocabulary": "Lessico",
    "other": "Altre correzioni",
}


def category_label(category: str) -> str:
    return _CATEGORY_IT.get(category, _CATEGORY_IT["other"])


def local_summary(stats: SessionStats, max_points: int) -> SessionSummary:
    """Wrap-up built from the numbers alone, used when Claude is not available."""
    points: list[SummaryPoint] = []
    if stats.weak_sounds:
        w = stats.weak_sounds[0]
        example = f", per esempio in {w.examples[0]}" if w.examples else ""
        points.append(
            SummaryPoint(
                title_it=w.title_it,
                detail_it=f"È il suono con il punteggio più basso della sessione ({w.mean_score:.0f} su 100){example}.",
            )
        )
    by_category: dict[str, list[GrammarIssue]] = {}
    for c in stats.corrections:
        by_category.setdefault(c.category, []).append(c)
    for category, items in sorted(by_category.items(), key=lambda kv: -len(kv[1])):
        first = items[0]
        points.append(
            SummaryPoint(
                title_it=category_label(category),
                detail_it=(
                    f"{len(items)} {'correzione' if len(items) == 1 else 'correzioni'}. "
                    f"Esempio: «{first.span}» diventa «{first.correction}»."
                ),
            )
        )
    pauses = _mean([float(f.pause_count) for f in stats.fluency])
    wpm = _mean([f.wpm for f in stats.fluency])
    if wpm is not None and pauses is not None:
        points.append(
            SummaryPoint(
                title_it="Scorrevolezza",
                detail_it=f"In media {wpm:.0f} parole al minuto e {pauses:.1f} pause per turno.",
            )
        )
    turns = stats.user_turns
    overview = (
        f"Hai completato {turns} {'turno' if turns == 1 else 'turni'} di conversazione."
        if turns
        else "La conversazione è terminata senza turni parlati."
    )
    if stats.mean_pronunciation is not None:
        overview += f" Punteggio medio di pronuncia: {stats.mean_pronunciation:.0f} su 100."
    return SessionSummary(overview_it=overview, points=points[:max_points])
