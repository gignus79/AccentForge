"""Acoustic model vocabulary (token <-> id), loadable without the model weights."""

from __future__ import annotations

import json
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import cast

from huggingface_hub import hf_hub_download  # pyright: ignore[reportUnknownVariableType]


@dataclass(frozen=True)
class Vocab:
    token_to_id: dict[str, int]
    blank_id: int

    @property
    def tokens(self) -> frozenset[str]:
        return frozenset(self.token_to_id)

    def id(self, token: str) -> int:
        return self.token_to_id[token]

    @property
    def id_to_token(self) -> dict[int, str]:
        return {v: k for k, v in self.token_to_id.items()}


@lru_cache(maxsize=4)
def load_vocab(model_id: str) -> Vocab:
    path = Path(hf_hub_download(model_id, "vocab.json"))
    raw = cast(dict[str, int], json.loads(path.read_text(encoding="utf-8")))
    blank = raw.get("<pad>", 0)
    special = {"<pad>", "<s>", "</s>", "<unk>"}
    token_to_id = {k: v for k, v in raw.items() if k not in special}
    return Vocab(token_to_id=token_to_id, blank_id=blank)
