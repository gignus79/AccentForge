"""Structured outputs Claude must return (PRD §4.2).

The JSON schema cannot express length limits: they are in the prompt and enforced after the
response (truncate, never fail).
"""

from __future__ import annotations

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
