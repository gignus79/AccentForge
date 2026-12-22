"""Audio I/O and preprocessing: 16 kHz mono float32, silence trim, peak normalization."""

from __future__ import annotations

import io
from pathlib import Path
from typing import cast

import numpy as np
import numpy.typing as npt
import soundfile as sf  # pyright: ignore[reportMissingTypeStubs]

from engine.core.config import AudioConfig

Wave = npt.NDArray[np.float32]

_TRIM_FRAME_SECONDS = 0.02
_TRIM_PAD_SECONDS = 0.1


def resample(wav: Wave, src_sr: int, dst_sr: int) -> Wave:
    if src_sr == dst_sr:
        return wav
    import torch
    import torchaudio.functional as F  # pyright: ignore[reportMissingTypeStubs]

    out = F.resample(torch.from_numpy(wav), src_sr, dst_sr)  # pyright: ignore[reportUnknownMemberType]
    return out.numpy().astype(np.float32)


def load_wav(path: Path, sample_rate: int) -> Wave:
    data, sr = cast(
        tuple[npt.NDArray[np.float64], int], sf.read(str(path), dtype="float32", always_2d=True)
    )  # pyright: ignore[reportUnknownMemberType]
    mono = data.mean(axis=1).astype(np.float32)
    return resample(mono, sr, sample_rate)


def decode_wav(data: bytes, sample_rate: int) -> Wave:
    """Decode a WAV file held in memory to mono float32 at ``sample_rate``."""
    buf, sr = cast(
        tuple[npt.NDArray[np.float32], int],
        sf.read(io.BytesIO(data), dtype="float32", always_2d=True),  # pyright: ignore[reportUnknownMemberType]
    )
    return resample(buf.mean(axis=1).astype(np.float32), sr, sample_rate)


def encode_wav(wav: Wave, sample_rate: int) -> bytes:
    """Encode mono float32 audio as a 16-bit PCM WAV file in memory."""
    out = io.BytesIO()
    sf.write(out, wav, sample_rate, format="WAV", subtype="PCM_16")  # pyright: ignore[reportUnknownMemberType]
    return out.getvalue()


def peak_dbfs(wav: Wave) -> float:
    peak = float(np.abs(wav).max()) if wav.size else 0.0
    return 20 * float(np.log10(peak)) if peak > 0 else float("-inf")


def save_wav(path: Path, wav: Wave, sample_rate: int) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(path), wav, sample_rate, subtype="PCM_16")  # pyright: ignore[reportUnknownMemberType]


def trim_bounds(wav: Wave, sample_rate: int, threshold_db: float) -> tuple[int, int]:
    """Sample range [start, end) left after trimming leading and trailing silence."""
    frame = max(1, int(sample_rate * _TRIM_FRAME_SECONDS))
    n = len(wav) // frame
    if n == 0:
        return 0, len(wav)
    rms = np.sqrt(np.mean(wav[: n * frame].reshape(n, frame) ** 2, axis=1) + 1e-12)
    db = 20 * np.log10(rms / (rms.max() + 1e-12))
    active = np.flatnonzero(db > -threshold_db)
    if active.size == 0:
        return 0, len(wav)
    pad = int(sample_rate * _TRIM_PAD_SECONDS)
    start = max(0, int(active[0]) * frame - pad)
    end = min(len(wav), (int(active[-1]) + 1) * frame + pad)
    return start, end


def trim_silence(wav: Wave, sample_rate: int, threshold_db: float) -> Wave:
    start, end = trim_bounds(wav, sample_rate, threshold_db)
    return wav[start:end]


def preprocess_with_offset(wav: Wave, sample_rate: int, cfg: AudioConfig) -> tuple[Wave, int]:
    """Trimmed, peak-normalized audio and the number of leading samples that were removed."""
    start, end = trim_bounds(wav, sample_rate, cfg.trim_silence_db)
    out = wav[start:end]
    peak = float(np.abs(out).max()) if out.size else 0.0
    if peak > 0:
        out = (out * (cfg.target_peak / peak)).astype(np.float32)
    return out, start


def preprocess(wav: Wave, sample_rate: int, cfg: AudioConfig) -> Wave:
    return preprocess_with_offset(wav, sample_rate, cfg)[0]
