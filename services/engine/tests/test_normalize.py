from engine.phonetics.normalize import normalize_phone, normalize_phones

VOCAB = frozenset(
    {"t", "ʃ", "tʃ", "dʒ", "aɪ", "oʊ", "ɑːɹ", "ɑː", "ɹ", "ɡ", "iː", "i", "ɜː", "ə", "l", "əl", "a"}
)


def test_identity_for_vocab_tokens() -> None:
    for tok in ("tʃ", "aɪ", "ɑːɹ", "əl"):
        assert normalize_phone(tok, VOCAB) == [tok]


def test_strips_stress_and_ties() -> None:
    assert normalize_phone("ˈaɪ", VOCAB) == ["aɪ"]
    assert normalize_phone("t͡ʃ", VOCAB) == ["tʃ"]


def test_ascii_lookalikes() -> None:
    assert normalize_phone("g", VOCAB) == ["ɡ"]
    assert normalize_phone("r", VOCAB) == ["ɹ"]


def test_drops_length_mark_when_missing() -> None:
    assert normalize_phone("aː", VOCAB) == ["a"]


def test_greedy_split_of_compounds() -> None:
    assert normalize_phone("ɑːɹə", VOCAB) == ["ɑːɹ", "ə"]


def test_unmappable_is_dropped() -> None:
    assert normalize_phone("ʘ", VOCAB) == []


def test_sequence() -> None:
    assert normalize_phones(["ˈɡ", "oʊ", "ɪ"], VOCAB | {"ɪ"}) == ["ɡ", "oʊ", "ɪ"]
