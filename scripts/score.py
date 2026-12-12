"""Score a recording against a target sentence.

    uv run --project services/engine python scripts/score.py \
        --text "I think the bird is here" --wav file.wav --accent en-US [--pretty]
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from engine.core.audio import load_wav
from engine.core.config import default_scoring_config
from engine.phonetics.factory import build_scorer
from engine.phonetics.scoring import SentenceScore

_COLOR = {"green": "\033[32m", "yellow": "\033[33m", "red": "\033[31m"}
_RESET = "\033[0m"


def render(result: SentenceScore) -> str:
    lines = [
        " ".join(f"{_COLOR[w.color]}{w.word}({w.score:.0f}){_RESET}" for w in result.words),
        f"overall {result.overall_score} [{result.color}]  total {result.timings.total_ms:.0f} ms"
        f"  (acoustic {result.timings.acoustic_ms:.0f} ms, scoring {result.timings.scoring_ms:.0f} ms)",
    ]
    for w in result.words:
        bad = [p for p in w.phonemes if p.error_type != "none" or p.score < 70]
        for p in bad:
            lines.append(
                f"  {w.word}: /{p.expected or '∅'}/ -> [{p.detected or '∅'}]"
                f"  {p.error_type}  score {p.score:.0f}  llr {p.llr}"
            )
    lines.append("free decode: " + " ".join(result.free_decode))
    return "\n".join(lines)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--text", required=True)
    ap.add_argument("--wav", required=True, type=Path)
    ap.add_argument("--accent", choices=["en-US", "en-GB"], default="en-US")
    ap.add_argument("--pretty", action="store_true", help="human readable output instead of JSON")
    args = ap.parse_args()

    cfg = default_scoring_config()
    scorer = build_scorer(cfg)
    wav = load_wav(args.wav, cfg.acoustic.sample_rate)
    result = scorer.score(wav, args.text, args.accent)
    print(render(result) if args.pretty else result.model_dump_json(indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
