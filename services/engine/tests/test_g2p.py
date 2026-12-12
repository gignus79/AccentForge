import pytest

from engine.core.config import default_scoring_config
from engine.phonetics import levenshtein
from engine.phonetics.g2p import EspeakG2P, _assign_groups, tokenize_words
from engine.phonetics.vocab import load_vocab


@pytest.fixture(scope="module")
def g2p() -> EspeakG2P:
    return EspeakG2P(load_vocab(default_scoring_config().acoustic.model_id).tokens)


def test_tokenize_keeps_contractions() -> None:
    assert tokenize_words("I'm going, don’t stop!") == ["I'm", "going", "don't", "stop"]


def test_word_boundaries_preserved_when_espeak_merges(g2p: EspeakG2P) -> None:
    words = g2p.phonemize("singing in the car", "en-US")
    assert [w.word for w in words] == ["singing", "in", "the", "car"]
    assert words[1].phones == ["ɪ", "n"]
    assert words[2].phones == ["ð", "ə"]


def test_accent_differences(g2p: EspeakG2P) -> None:
    # no vowel after "car", otherwise espeak (correctly) adds a linking r in both accents
    us = {w.word: w.phones for w in g2p.phonemize("the car was better", "en-US")}
    gb = {w.word: w.phones for w in g2p.phonemize("the car was better", "en-GB")}
    assert "ɹ" in "".join(us["car"])  # rhotic
    assert "ɹ" not in "".join(gb["car"])  # non-rhotic
    assert "ɾ" in us["better"]  # US flap
    assert "t" in gb["better"]


def test_weak_forms_from_sentence_context(g2p: EspeakG2P) -> None:
    words = {w.word: w.phones for w in g2p.phonemize("I want to go", "en-US")}
    assert words["to"] == ["t", "ə"]


def test_all_phones_in_vocab(g2p: EspeakG2P) -> None:
    vocab = load_vocab(default_scoring_config().acoustic.model_id).tokens
    for accent in ("en-US", "en-GB"):
        for w in g2p.phonemize("Harry thought the girl would sing a little song.", accent):
            assert w.phones, w.word
            assert set(w.phones) <= vocab


def test_assign_groups_splits_merged_group() -> None:
    iso = [["ɪ", "n"], ["ð", "ə"], ["k", "ɑːɹ"]]
    groups = [["ɪ", "n", "ð", "ə"], ["k", "ɑːɹ"]]
    assert _assign_groups(iso, groups) == iso


def test_levenshtein_ops() -> None:
    ops = [e.op for e in levenshtein.align(["a", "b", "c"], ["a", "x", "c", "d"])]
    assert ops == ["match", "sub", "match", "ins"]
    assert levenshtein.distance(["a", "b"], ["b"]) == 1
