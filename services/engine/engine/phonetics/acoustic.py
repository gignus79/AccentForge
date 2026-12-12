"""wav2vec2 CTC phoneme model: audio -> frame-level log posteriors over espeak-style tokens."""

from __future__ import annotations

import logging
from typing import Any, cast

import numpy as np
import torch

from engine.core.audio import Wave
from engine.core.config import AcousticConfig
from engine.phonetics.vocab import Vocab, load_vocab

log = logging.getLogger(__name__)


def pick_device(pref: str) -> torch.device:
    if pref in ("auto", "mps") and torch.backends.mps.is_available():
        return torch.device("mps")
    return torch.device("cpu")


class AcousticModel:
    def __init__(self, cfg: AcousticConfig) -> None:
        from transformers import Wav2Vec2FeatureExtractor, Wav2Vec2ForCTC

        self.cfg = cfg
        self.vocab: Vocab = load_vocab(cfg.model_id)
        self._fe: Any = Wav2Vec2FeatureExtractor.from_pretrained(cfg.model_id)  # pyright: ignore[reportUnknownMemberType]
        model: Any = Wav2Vec2ForCTC.from_pretrained(cfg.model_id)  # pyright: ignore[reportUnknownMemberType]
        self.device = pick_device(cfg.device)
        self._model: Any = model.eval().to(self.device)
        ratio = cast(int, getattr(model.config, "inputs_to_logits_ratio", 320))
        self.frame_seconds = ratio / cfg.sample_rate

    @torch.inference_mode()
    def emissions(self, wav: Wave) -> torch.Tensor:
        """Return log-softmax emissions, shape (frames, vocab), float32 on CPU."""
        feats: Any = self._fe(wav, sampling_rate=self.cfg.sample_rate, return_tensors="pt")
        x = cast(torch.Tensor, feats.input_values)
        try:
            logits = cast(torch.Tensor, self._model(x.to(self.device)).logits)
        except RuntimeError as exc:  # MPS op not supported -> CPU fallback, permanently
            if self.device.type != "mps":
                raise
            log.warning("MPS inference failed (%s), falling back to CPU", exc)
            self.device = torch.device("cpu")
            self._model = self._model.to(self.device)
            logits = cast(torch.Tensor, self._model(x).logits)
        return torch.log_softmax(logits[0].float(), dim=-1).cpu()

    def warmup(self) -> None:
        self.emissions(np.zeros(self.cfg.sample_rate, dtype=np.float32))
