"""Curated drill sentences and the splitting of pasted text."""

from __future__ import annotations

from functools import lru_cache

import pytest
from fastapi.testclient import TestClient

from engine.core.app_config import default_app_config
from engine.core.config import Accent, default_scoring_config
from engine.core.drill_sentences import default_curated, split_user_text
from engine.phonetics.acoustic import load_vocab
from engine.phonetics.g2p import EspeakG2P, tokenize_words

MAX_WORDS = 15
ALL = [(g.id, s.text) for g in default_curated() for s in g.sentences]


@lru_cache(maxsize=1)
def g2p() -> EspeakG2P:
    return EspeakG2P(load_vocab(default_scoring_config().acoustic.model_id).tokens)


def test_curated_set_shape() -> None:
    groups = default_curated()
    assert len(groups) == 6
    assert all(len(g.sentences) == 10 for g in groups)
    assert len({text for _, text in ALL}) == len(ALL)
    assert all(1 <= len(tokenize_words(text)) <= MAX_WORDS for _, text in ALL)


@pytest.mark.parametrize("accent", ["en-US", "en-GB"])
def test_every_sentence_contains_its_target_sound(accent: Accent) -> None:
    targets = {g.id: set(g.target_phonemes) for g in default_curated()}
    missing = [
        text
        for gid, text in ALL
        if not targets[gid] & {p for w in g2p().phonemize(text, accent) for p in w.phones}
    ]
    assert missing == []


def test_split_user_text() -> None:
    text = "Hello there! " + " ".join(f"w{i}" for i in range(20)) + ".\nShort one. Hello there!"
    pieces = split_user_text(text, MAX_WORDS)
    assert pieces[0] == "Hello there!"
    assert [len(tokenize_words(p)) for p in pieces[1:3]] == [10, 10]  # balanced, not 15 + 5
    assert pieces[3] == "Short one."
    assert len(pieces) == 4  # the repeated "Hello there!" is dropped
    assert split_user_text("  ... — !! ", MAX_WORDS) == []
    # hyphenated words count as two words for the scorer
    assert all(len(tokenize_words(p)) <= 3 for p in split_user_text("a well-known b c d e", 3))


def test_sentences_api(client: TestClient) -> None:
    body = client.get("/drill/sentences").json()
    assert body["groups"][0]["id"] == "th"
    assert body["user_sentences"] == []

    created = client.post("/drill/sentences", json={"text": "I like it. I like it. Me too!"}).json()
    assert [c["text"] for c in created] == ["I like it.", "Me too!"]
    again = client.post("/drill/sentences", json={"text": "Me too!"}).json()
    assert again == [created[1]]  # no duplicate rows
    assert client.get("/drill/sentences").json()["user_sentences"] == created

    assert client.delete(f"/drill/sentences/{created[0]['id']}").status_code == 204
    assert client.delete(f"/drill/sentences/{created[0]['id']}").status_code == 404
    assert client.post("/drill/sentences", json={"text": "?!"}).status_code == 422
    too_long = "a " * (default_app_config().drill.max_user_text_chars // 2 + 1)
    assert client.post("/drill/sentences", json={"text": too_long}).status_code == 422
