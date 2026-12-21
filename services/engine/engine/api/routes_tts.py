"""POST /tts: model audio for a sentence, from the disk cache when possible (PRD §3.7)."""

from __future__ import annotations

from typing import Protocol, cast

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel

from engine.api.context import EngineContext
from engine.api.deps import require_component
from engine.core.audio import Wave, encode_wav
from engine.core.config import Accent
from engine.core.user_settings import InvalidSettingError, voice_matches
from engine.db.settings_repo import load_settings
from engine.tts.cache import TtsCache, cache_key


class _Synth(Protocol):
    def synthesize(
        self, text: str, accent: Accent, voice: str | None, speed: float, sample_rate: int
    ) -> Wave: ...


class TtsRequest(BaseModel):
    text: str
    accent: Accent | None = None  # default: the user's accent
    speed: float | None = None  # default: the user's speed
    voice: str | None = None  # default: the user's voice for the accent


def tts_router(ctx: EngineContext) -> APIRouter:
    r = APIRouter(tags=["tts"])
    cfg = ctx.app_cfg.tts
    cache = TtsCache(ctx.app_cfg.data_path(ctx.app_cfg.storage.tts_cache_dir))

    @r.post(
        "/tts",
        response_class=Response,
        responses={200: {"content": {"audio/wav": {}}, "description": "16-bit PCM WAV"}},
    )
    async def tts(req: TtsRequest) -> Response:  # pyright: ignore[reportUnusedFunction]
        text = " ".join(req.text.split())
        if not text or len(text) > cfg.max_chars:
            raise HTTPException(422, f"text must be 1-{cfg.max_chars} characters")
        user = load_settings(ctx.db, ctx.app_cfg.user_defaults)
        accent = req.accent or user.accent
        speed = req.speed if req.speed is not None else user.tts_speed
        voice = req.voice or user.tts_voice[accent]
        if speed not in ctx.app_cfg.user_limits.tts_speeds:
            raise HTTPException(422, f"speed must be one of {ctx.app_cfg.user_limits.tts_speeds}")
        try:
            voice_matches(voice, accent)
        except InvalidSettingError as exc:
            raise HTTPException(422, str(exc)) from exc

        key = cache_key(text, accent, voice, speed, cfg.cache_version)
        data = cache.get(key)
        hit = data is not None
        if data is None:
            synth = cast(_Synth, require_component(ctx, "tts"))
            wav = await ctx.jobs.run(
                lambda: synth.synthesize(text, accent, voice, speed, cfg.sample_rate)
            )
            data = encode_wav(wav, cfg.sample_rate)
            cache.put(key, data)
        return Response(
            content=data, media_type="audio/wav", headers={"X-Tts-Cache": "hit" if hit else "miss"}
        )

    return r
