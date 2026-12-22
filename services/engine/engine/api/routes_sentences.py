"""/drill/sentences: the curated set plus the sentences the user pasted (PRD §5.2)."""

from __future__ import annotations

import json

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, Field
from sqlmodel import col, select

from engine.api.context import EngineContext
from engine.core.drill_sentences import SentenceGroup, default_curated, split_user_text
from engine.db.models import DrillSentence


class UserSentence(BaseModel):
    id: int
    text: str


class GeneratedSentenceOut(BaseModel):
    id: int
    text: str
    target_phonemes: list[str]
    level: str | None
    accent: str | None


class SentencesResponse(BaseModel):
    groups: list[SentenceGroup]
    user_sentences: list[UserSentence]
    generated_sentences: list[GeneratedSentenceOut]  # written by Claude for target sounds


class UserTextIn(BaseModel):
    text: str = Field(min_length=1)


def sentences_router(ctx: EngineContext) -> APIRouter:
    r = APIRouter(tags=["drill"])
    cfg = ctx.app_cfg.drill

    def user_sentences() -> list[UserSentence]:
        with ctx.db.session() as s:
            rows = s.exec(
                select(DrillSentence)
                .where(DrillSentence.source == "user")
                .order_by(col(DrillSentence.id))
            ).all()
        return [UserSentence(id=row.id, text=row.text) for row in rows if row.id is not None]

    def generated_sentences() -> list[GeneratedSentenceOut]:
        with ctx.db.session() as s:
            rows = s.exec(
                select(DrillSentence)
                .where(DrillSentence.source == "claude")
                .order_by(col(DrillSentence.id).desc())
            ).all()
        return [
            GeneratedSentenceOut(
                id=row.id,
                text=row.text,
                target_phonemes=json.loads(row.target_phonemes_json),
                level=row.level,
                accent=row.accent,
            )
            for row in rows
            if row.id is not None
        ]

    @r.get("/drill/sentences", response_model=SentencesResponse)
    def list_sentences() -> SentencesResponse:  # pyright: ignore[reportUnusedFunction]
        return SentencesResponse(
            groups=default_curated(),
            user_sentences=user_sentences(),
            generated_sentences=generated_sentences(),
        )

    @r.post("/drill/sentences", response_model=list[UserSentence])
    def add_user_text(body: UserTextIn) -> list[UserSentence]:  # pyright: ignore[reportUnusedFunction]
        """Splits pasted text into sentences of at most drill.max_words words and keeps them."""
        if len(body.text) > cfg.max_user_text_chars:
            raise HTTPException(422, f"text longer than {cfg.max_user_text_chars} characters")
        pieces = split_user_text(body.text, cfg.max_words)
        if not pieces:
            raise HTTPException(422, "no English words in the text")
        existing = {u.text: u for u in user_sentences()}
        out: list[UserSentence] = []
        with ctx.db.session() as s:
            for text in pieces:
                if text in existing:
                    out.append(existing[text])
                    continue
                row = DrillSentence(text=text, target_phonemes_json=json.dumps([]), source="user")
                s.add(row)
                s.commit()
                assert row.id is not None
                out.append(UserSentence(id=row.id, text=text))
        return out

    @r.delete("/drill/sentences/{sentence_id}", status_code=204)
    def delete_user_sentence(sentence_id: int) -> Response:  # pyright: ignore[reportUnusedFunction]
        with ctx.db.session() as s:
            row = s.get(DrillSentence, sentence_id)
            if row is None or row.source not in ("user", "claude"):
                raise HTTPException(404, f"sentence {sentence_id} not found")
            s.delete(row)
            s.commit()
        return Response(status_code=204)

    return r
