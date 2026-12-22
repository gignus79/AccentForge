"""Dashboard of weak points and targeted practice (PRD §5.4): /analytics/weaknesses,
/recovery-sessions and /drill/generate."""

from __future__ import annotations

import json
import logging
from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field
from sqlmodel import select

from engine.api.context import EngineContext
from engine.api.deps import ClaudeAccess, Unavailable, get_g2p, unavailable
from engine.core.analytics import (
    InsertionStat,
    SoundStat,
    insertion_stats,
    sound_stats,
    streak_days,
)
from engine.core.config import Accent
from engine.core.drill_sentences import Level, default_curated
from engine.core.recovery import PoolSentence, pick_sentences
from engine.core.timeutil import local_day
from engine.db.analytics_repo import (
    attempts_per_text,
    attempts_since,
    grammar_issues_since,
    phoneme_observations,
)
from engine.db.models import DrillSentence, utcnow
from engine.db.settings_repo import load_settings
from engine.db.usage_repo import record_llm_call
from engine.llm.client import LlmError
from engine.llm.conversation import category_label
from engine.llm.generation import (
    TargetSound,
    check_generated,
    generation_system_prompt,
    generation_user_prompt,
    phonemes_in,
)
from engine.llm.schemas import GeneratedDrillSet
from engine.phonetics.tips import default_tips
from engine.phonetics.version import scorer_version

log = logging.getLogger(__name__)


class Overview(BaseModel):
    days: int
    scorer_version: str
    attempts: int  # scored by the current scorer version, in the period
    drill_attempts: int
    conversation_turns: int
    excluded_attempts: int  # other scorer versions: not comparable, left out of every figure
    practice_days: int
    streak_days: int
    mean_score: float | None
    best_score: float | None


class DayScore(BaseModel):
    day: str
    mean_score: float
    attempts: int


class FluencyDay(BaseModel):
    day: str
    wpm: float
    pauses_per_attempt: float
    fillers_per_attempt: float
    attempts: int


class GrammarExample(BaseModel):
    span: str
    correction: str
    explanation: str


class GrammarStat(BaseModel):
    category: str
    label_it: str
    count: int
    examples: list[GrammarExample]


class WeaknessesResponse(BaseModel):
    overview: Overview
    sounds: list[SoundStat]  # weakest first
    insertions: list[InsertionStat]
    score_trend: list[DayScore]
    fluency_trend: list[FluencyDay]
    grammar: list[GrammarStat]


class RecoveryTarget(BaseModel):
    key: str
    tip_id: str | None
    title_it: str
    keyword: str | None
    phonemes: list[str]
    mean_score: float | None  # None when the target does not come from the user's history


class PracticeSentence(BaseModel):
    text: str
    target_phonemes: list[str]
    level: Level | None
    source: Literal["curated", "claude"]


class RecoveryRequest(BaseModel):
    phonemes: list[str] | None = None  # default: the weakest sounds of the user's history
    count: int | None = Field(default=None, ge=1)
    use_claude: bool = True  # add new sentences written for these sounds, when Claude is available


class RecoverySession(BaseModel):
    accent: Accent
    based_on: Literal["request", "history", "defaults"]
    targets: list[RecoveryTarget]
    sentences: list[PracticeSentence]
    verified: bool  # every sentence was checked with the G2P to contain a target sound
    claude: Unavailable | None  # why no new sentences were generated, when they were asked for


class GenerateRequest(BaseModel):
    target_phonemes: list[str] = Field(min_length=1)
    count: int | None = Field(default=None, ge=1)
    level: Level = "B1"
    accent: Accent | None = None


class GenerateResponse(BaseModel):
    status: Literal["ok", "unavailable"]
    unavailable: Unavailable | None
    sentences: list[PracticeSentence]


def _mean(values: list[float]) -> float:
    return round(sum(values) / len(values), 1)


def analytics_router(ctx: EngineContext) -> APIRouter:
    r = APIRouter(tags=["analytics"])
    cfg = ctx.app_cfg.analytics
    gen_cfg = ctx.app_cfg.llm.drill_generation
    max_words = ctx.app_cfg.drill.max_words
    version = scorer_version(ctx.scoring_cfg)
    g2p_cache: dict[tuple[str, Accent], tuple[str, ...]] = {}

    def since(days: int) -> datetime:
        return utcnow() - timedelta(days=days)

    def stats(days: int) -> list[SoundStat]:
        return sound_stats(
            phoneme_observations(ctx.db, version=version, since=since(days)),
            default_tips(),
            min_observations=cfg.min_phoneme_observations,
            max_confusions=cfg.max_confusions,
            max_examples=cfg.max_examples,
        )

    @r.get("/analytics/weaknesses", response_model=WeaknessesResponse)
    def weaknesses(  # pyright: ignore[reportUnusedFunction]
        days: int = Query(default=cfg.default_days, ge=1, le=cfg.max_days),
    ) -> WeaknessesResponse:
        start = since(days)
        rows = attempts_since(ctx.db, start)
        current = [x for x in rows if x.attempt.scorer_version == version]
        scores = [x.attempt.overall_score for x in current]
        by_day: dict[str, list[float]] = defaultdict(list)
        fluency_by_day: dict[str, list[tuple[float, int, int]]] = defaultdict(list)
        for x in current:
            a = x.attempt
            by_day[local_day(a.created_at)].append(a.overall_score)
            if a.wpm is not None:
                fluency_by_day[local_day(a.created_at)].append(
                    (a.wpm, a.pause_count or 0, a.filler_count or 0)
                )
        # the streak looks at every practice day, not only at the chosen period
        all_days = {local_day(x.attempt.created_at) for x in attempts_since(ctx.db, None)}

        grammar: dict[str, list[GrammarExample]] = defaultdict(list)
        for g in grammar_issues_since(ctx.db, start):
            grammar[g.category].append(
                GrammarExample(span=g.span, correction=g.correction, explanation=g.explanation)
            )
        observations = phoneme_observations(ctx.db, version=version, since=start)
        return WeaknessesResponse(
            overview=Overview(
                days=days,
                scorer_version=version,
                attempts=len(current),
                drill_attempts=sum(x.mode == "drill" for x in current),
                conversation_turns=sum(x.mode == "conversation" for x in current),
                excluded_attempts=len(rows) - len(current),
                practice_days=len(by_day),
                streak_days=streak_days(sorted(all_days), date.today()),
                mean_score=_mean(scores) if scores else None,
                best_score=max(scores) if scores else None,
            ),
            sounds=sound_stats(
                observations,
                default_tips(),
                min_observations=cfg.min_phoneme_observations,
                max_confusions=cfg.max_confusions,
                max_examples=cfg.max_examples,
            )[: cfg.max_phonemes],
            insertions=insertion_stats(observations, default_tips(), cfg.max_examples),
            score_trend=[
                DayScore(day=d, mean_score=_mean(v), attempts=len(v))
                for d, v in sorted(by_day.items())
            ],
            fluency_trend=[
                FluencyDay(
                    day=d,
                    wpm=_mean([w for w, _, _ in v]),
                    pauses_per_attempt=_mean([float(p) for _, p, _ in v]),
                    fillers_per_attempt=_mean([float(f) for _, _, f in v]),
                    attempts=len(v),
                )
                for d, v in sorted(fluency_by_day.items())
            ],
            grammar=sorted(
                (
                    GrammarStat(
                        category=c,
                        label_it=category_label(c),
                        count=len(items),
                        examples=items[: cfg.max_examples],
                    )
                    for c, items in grammar.items()
                ),
                key=lambda g: -g.count,
            ),
        )

    # ---- practice material ----------------------------------------------------------------

    def contained(text: str, accent: Accent) -> tuple[str, ...] | None:
        """Phonemes of a sentence according to the G2P; None when the G2P cannot run."""
        key = (text, accent)
        if key not in g2p_cache:
            try:
                g2p_cache[key] = tuple(phonemes_in(text, accent, get_g2p(ctx)))
            except Exception:
                log.warning("G2P unavailable: practice sentences are not verified", exc_info=True)
                return None
        return g2p_cache[key]

    def stored_generated(accent: Accent) -> list[DrillSentence]:
        with ctx.db.session() as s:
            rows = s.exec(select(DrillSentence).where(DrillSentence.source == "claude")).all()
        return [row for row in rows if row.accent in (None, accent)]

    def pool(accent: Accent) -> tuple[list[PoolSentence], bool]:
        """Every sentence the app has for this accent, and whether the G2P verified them."""
        out: list[PoolSentence] = []
        verified = True
        for group in default_curated():
            for sentence in group.sentences:
                phones = contained(sentence.text, accent)
                if phones is None:  # trust the group's declaration instead
                    verified = False
                    phones = tuple(group.target_phonemes)
                out.append(PoolSentence(sentence.text, phones, sentence.level, "curated"))
        for row in stored_generated(accent):
            phones = contained(row.text, accent)
            if phones is None:
                verified = False
                phones = tuple(json.loads(row.target_phonemes_json))
            out.append(PoolSentence(row.text, phones, row.level, "claude"))
        return out, verified

    def target_for(phonemes: list[str], stat: SoundStat | None = None) -> RecoveryTarget:
        tip = default_tips().for_expected(phonemes[0])
        return RecoveryTarget(
            key=stat.key if stat else (tip.id if tip else phonemes[0]),
            tip_id=tip.id if tip else None,
            title_it=tip.title_it if tip else f"/{phonemes[0]}/",
            keyword=tip.keyword if tip else None,
            phonemes=phonemes,
            mean_score=stat.mean_score if stat else None,
        )

    def generate(
        targets: list[RecoveryTarget], count: int, level: Level, accent: Accent, known: list[str]
    ) -> tuple[list[PracticeSentence], Unavailable | None]:
        """New sentences from Claude, kept only when the G2P finds a target sound in them."""
        access = ClaudeAccess(ctx)
        if access.problem is not None:
            return [], unavailable(access.problem)
        wanted = [p for t in targets for p in t.phonemes]
        try:
            g2p = get_g2p(ctx)
            res = access.client.parse(
                model=access.settings.coach_model,
                system=generation_system_prompt(accent, level, max_words),
                user=generation_user_prompt(
                    [TargetSound(t.phonemes, t.title_it, t.keyword) for t in targets], count, known
                ),
                output_type=GeneratedDrillSet,
                max_tokens=gen_cfg.max_tokens,
                effort=gen_cfg.effort,
            )
        except LlmError as exc:
            return [], unavailable(exc.reason)
        except Exception:
            log.warning("G2P unavailable: nothing generated", exc_info=True)
            return [], unavailable("api_error")
        record_llm_call(
            ctx.db,
            session_id=None,
            purpose="drill_generation",
            model=res.model,
            usage=res.usage,
            latency_ms=res.latency_ms,
        )
        checked = check_generated(res.parsed, wanted, accent, g2p, max_words, known)[:count]
        with ctx.db.session() as s:
            for c in checked:
                s.add(
                    DrillSentence(
                        text=c.text,
                        accent=accent,
                        target_phonemes_json=json.dumps(c.target_phonemes, ensure_ascii=False),
                        source="claude",
                        level=c.level,
                    )
                )
            s.commit()
        return (
            [
                PracticeSentence(
                    text=c.text, target_phonemes=c.target_phonemes, level=c.level, source="claude"
                )
                for c in checked
            ],
            None,
        )

    @r.post("/recovery-sessions", response_model=RecoverySession)
    def recovery(req: RecoveryRequest) -> RecoverySession:  # pyright: ignore[reportUnusedFunction]
        """A practice set for the user's weakest sounds (or for the sounds asked for).

        Always answers: curated sentences are chosen locally; with Claude available, new sentences
        for the same sounds are added in front. Every sentence contains a target sound.
        """
        accent = load_settings(ctx.db, ctx.app_cfg.user_defaults).accent
        count = min(req.count or cfg.recovery_sentences, gen_cfg.max_count)
        based_on: Literal["request", "history", "defaults"]
        if req.phonemes:
            based_on = "request"
            seen: dict[str, RecoveryTarget] = {}
            for phoneme in req.phonemes:
                target = target_for([phoneme])
                if target.key in seen:
                    merged = [*seen[target.key].phonemes, phoneme]
                    seen[target.key] = seen[target.key].model_copy(
                        update={"phonemes": list(dict.fromkeys(merged))}
                    )
                else:
                    seen[target.key] = target
            targets = list(seen.values())
        else:
            worst = [s for s in stats(cfg.default_days) if s.error_count > 0]
            if worst:
                based_on = "history"
                targets = [target_for(s.phonemes, s) for s in worst[: cfg.recovery_phonemes]]
            else:  # no history yet: the sounds Italian speakers find hardest
                based_on = "defaults"
                groups = default_curated()[: cfg.recovery_phonemes]
                targets = [target_for(list(g.target_phonemes)) for g in groups]

        sentences_pool, verified = pool(accent)
        known = [s.text for s in sentences_pool]
        generated: list[PracticeSentence] = []
        problem: Unavailable | None = None
        if req.use_claude:
            generated, problem = generate(targets, max(1, count // 2), "B1", accent, known)
        picked = pick_sentences(
            sentences_pool,
            [t.phonemes for t in targets],
            count - len(generated),
            attempts_per_text(ctx.db),
        )
        local = [
            PracticeSentence(
                text=p.sentence.text,
                target_phonemes=p.target_phonemes,
                level=p.sentence.level,  # pyright: ignore[reportArgumentType]
                source="claude" if p.sentence.source == "claude" else "curated",
            )
            for p in picked
        ]
        return RecoverySession(
            accent=accent,
            based_on=based_on,
            targets=targets,
            sentences=[*generated, *local],
            verified=verified,
            claude=problem,
        )

    @r.post("/drill/generate", response_model=GenerateResponse, tags=["drill"])
    def drill_generate(req: GenerateRequest) -> GenerateResponse:  # pyright: ignore[reportUnusedFunction]
        """Sentences written by Claude for the given sounds (PRD §5.2). Needs the API key."""
        accent = req.accent or load_settings(ctx.db, ctx.app_cfg.user_defaults).accent
        count = min(req.count or gen_cfg.default_count, gen_cfg.max_count)
        if count < 1:
            raise HTTPException(422, "count must be at least 1")
        targets = [target_for([p]) for p in dict.fromkeys(req.target_phonemes)]
        known = [s.text for s in pool(accent)[0]]
        sentences, problem = generate(targets, count, req.level, accent, known)
        return GenerateResponse(
            status="unavailable" if problem else "ok", unavailable=problem, sentences=sentences
        )

    return r
