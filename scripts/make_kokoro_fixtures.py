"""Generate Kokoro fixtures: correct reference audio and synthetic-error audio for every
sentence, accent and configured voice.  uv run --project services/engine python scripts/make_kokoro_fixtures.py
"""

from __future__ import annotations

import argparse
import logging
import warnings

from engine.core.audio import save_wav
from engine.core.config import default_scoring_config
from engine.core.fixtures import fixture_path, load_catalog
from engine.tts.kokoro_tts import KokoroTTS


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true", help="regenerate existing files")
    args = ap.parse_args()
    warnings.filterwarnings("ignore")
    logging.disable(logging.WARNING)

    sr = default_scoring_config().acoustic.sample_rate
    cat = load_catalog()
    tts = KokoroTTS()
    made = 0
    for accent, voices in cat.kokoro_voices.items():
        for voice in voices:
            for s in cat.sentences:
                path = fixture_path(s.id, accent, "kokoro", voice)
                if args.force or not path.exists():
                    save_wav(path, tts.synthesize(s.text, accent, voice=voice, sample_rate=sr), sr)
                    made += 1
                path = fixture_path(s.id, accent, "synerr", voice)
                if args.force or not path.exists():
                    edits = [(e.word, e.from_, e.to) for e in s.synthetic_errors]
                    wav, ps = tts.synthesize_with_edits(
                        s.text, edits, accent, voice=voice, sample_rate=sr
                    )
                    save_wav(path, wav, sr)
                    print(f"{path.name}: {ps}")
                    made += 1
    print(f"generated {made} files")


if __name__ == "__main__":
    main()
