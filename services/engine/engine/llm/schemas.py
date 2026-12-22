"""Structured outputs Claude must return (PRD §4.2).

The JSON schema cannot express length limits: they are in the prompt and enforced after the
response (truncate, never fail).
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel


class PhonemeIssue(BaseModel):
    word: str
    expected_ipa: str
    detected_ipa: str | None
    tip_it: str  # concrete articulation instruction, ~25 words


class DrillFeedback(BaseModel):
    summary_it: str  # one sentence
    top_issues: list[PhonemeIssue]  # at most 2, chosen among the issues in the scorer data
    next_attempt_tip_it: str


GrammarCategory = Literal[
    "tense",
    "preposition",
    "article",
    "word_order",
    "false_friend",
    "calque",
    "vocabulary",
    "other",
]
Level = Literal["A2", "B1", "B2", "C1"]


class GrammarIssue(BaseModel):
    span: str  # exact piece of the learner's turn
    category: GrammarCategory
    correction: str
    explanation_it: str


class ConversationTurnAnalysis(BaseModel):
    issues: list[GrammarIssue]
    natural_version: str  # how a native speaker would say it in the chosen accent
    pronunciation_focus: list[PhonemeIssue]  # at most 2, only from the scorer data


class GeneratedSentence(BaseModel):
    text: str  # at most ~15 words
    target_phonemes: list[str]
    level: Level


class GeneratedDrillSet(BaseModel):
    sentences: list[GeneratedSentence]


class SummaryPoint(BaseModel):
    title_it: str
    detail_it: str


class SessionSummary(BaseModel):
    overview_it: str  # one or two sentences on how the conversation went
    points: list[SummaryPoint]  # at most 3 things to work on
