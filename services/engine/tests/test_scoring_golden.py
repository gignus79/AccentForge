"""Golden regression tests for the scorer (load the acoustic model: marked slow).

Kokoro audio is "correct" speech: if it does not score green, the scorer is broken (PRD §3.7).
Synthetic consonant errors (θ->t, ð->d, dropped h) are reliably rendered by Kokoro and must be
flagged. Any change that breaks these must be investigated and must bump scorer_version.
"""

from __future__ import annotations

import pytest

from engine.core.audio import load_wav
from engine.core.config import Accent, default_scoring_config
from engine.core.fixtures import fixture_path, load_catalog
from engine.phonetics.scoring import Scorer, phoneme_score, scorer_version, word_score

pytestmark = pytest.mark.slow

ACCENTS: tuple[Accent, ...] = ("en-US", "en-GB")
# consonant categories whose synthetic errors Kokoro renders faithfully
RELIABLE_SYNTHETIC = {"θ": 0.85, "ð": 0.80, "h": 0.60}


@pytest.fixture(scope="module")
def scorer() -> Scorer:
    from engine.phonetics.factory import build_scorer

    return build_scorer()


def test_phoneme_score_monotonic() -> None:
    sc = default_scoring_config().score
    assert phoneme_score(-5, sc) < phoneme_score(0, sc) < phoneme_score(5, sc)
    assert 0 < phoneme_score(-50, sc) < 1 and 99 < phoneme_score(50, sc) <= 100


def test_scorer_version_tagged(scorer: Scorer) -> None:
    cfg = default_scoring_config()
    s = load_catalog().sentences[0]
    wav = load_wav(fixture_path(s.id, "en-US", "kokoro", "af_heart"), cfg.acoustic.sample_rate)
    res = scorer.score(wav, s.text, "en-US")
    assert res.scorer_version == scorer_version(cfg)
    assert all(w.start_ms is not None and w.end_ms is not None for w in res.words)
    starts = [w.start_ms or 0 for w in res.words]
    assert starts == sorted(starts)


@pytest.mark.parametrize("accent", ACCENTS)
def test_kokoro_scores_green_on_average(scorer: Scorer, accent: Accent) -> None:
    cfg = default_scoring_config()
    cat = load_catalog()
    overall: list[float] = []
    for voice in cat.kokoro_voices[accent]:
        for s in cat.sentences:
            wav = load_wav(fixture_path(s.id, accent, "kokoro", voice), cfg.acoustic.sample_rate)
            overall.append(scorer.score(wav, s.text, accent).overall_score)
    assert sum(overall) / len(overall) >= cfg.thresholds.green


@pytest.mark.parametrize("accent", ACCENTS)
@pytest.mark.parametrize("category", sorted(RELIABLE_SYNTHETIC))
def test_synthetic_consonant_errors_flagged(scorer: Scorer, accent: Accent, category: str) -> None:
    cfg = default_scoring_config()
    cat = load_catalog()
    flagged = total = 0
    for voice in cat.kokoro_voices[accent]:
        for s in (s for s in cat.sentences if s.category == category):
            wav = load_wav(fixture_path(s.id, accent, "synerr", voice), cfg.acoustic.sample_rate)
            res = scorer.score(wav, s.text, accent)
            used: set[int] = set()
            for ew in s.error_words:
                w = next(w for w in res.words if w.idx not in used and w.word.lower() == ew.lower())
                used.add(w.idx)
                total += 1
                flagged += cfg.color(word_score(w.phonemes, cfg)) != "green"
    assert flagged / total >= RELIABLE_SYNTHETIC[category]
