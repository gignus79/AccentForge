# AccentForge

Desktop app (macOS, Apple Silicon) for Italian speakers to train English pronunciation and fluency (en-US / en-GB).
The spec is `20261127_AccentForge_PRD.md`: read §0 (binding decisions) and the current phase in §10 before writing code.

## Status

- **Phase 0** (phonetic spike): **GO** on 2026-12-12. Why, and known limits: `docs/phase0_decision.md`.
  Report: `docs/phase0_report.md`. `scoring.toml` was deliberately left uncalibrated (40 clips are too few).
- **Phase 1** (Tauri app skeleton + Drill end-to-end, PRD §10): in progress.

## Commands (from repo root)

- `make setup`: espeak-ng + `uv sync` in `services/engine` + `pnpm install`
- `make dev`: the desktop app (Tauri 2 + Vite); the Rust shell starts the engine with `uv run engine`
- `make lint`: ruff + pyright (strict on `engine/phonetics`, `engine/core`) + tsc/eslint + clippy
- `make test`: pytest + vitest + cargo test. `make test-fast`: pytest without `slow` (loads the acoustic model, ~20 s)
- `make contracts`: regenerate `packages/contracts` (TS types) after changing any Pydantic API model
- `make fixtures`: Kokoro reference and synthetic-error audio
- `make record ACCENT=en-US`: guided user recording (interactive terminal, user runs it)
- `make spike`: go/no-go report · `make calibrate`: offline threshold sweep
- `make score TEXT="..." WAV=file.wav ACCENT=en-GB`
- `make engine` (`ARGS=--no-prewarm`): run the backend alone; it prints `ENGINE_READY port=<n> token=<t>` on stdout
- If an Anaconda env is active, uv warns about `VIRTUAL_ENV`: the Makefile already unsets it.

## Architecture of the scorer (services/engine/engine/phonetics)

- `g2p.py`: `G2P` protocol + `EspeakG2P` (phonemizer/espeak-ng, **GPL**: keep it behind the interface, PRD §9).
  Sentence-level espeak output (weak forms) re-split into words with a DP over isolated pronunciations.
- `normalize.py`: espeak symbols → acoustic-model vocabulary (mostly identity: the model is espeak-style).
- `acoustic.py`: `facebook/wav2vec2-lv-60-espeak-cv-ft` (Apache-2.0), MPS with CPU fallback.
- `scoring.py`: GOP on **CTC sequence likelihoods**: per phoneme, logP(expected) − max logP(expected with that
  phoneme substituted by a competitor or deleted). Forced alignment (torchaudio) only for timing. Insertions = greedy
  decode + Levenshtein, confirmed by likelihood gain. Word = weighted mean blended with min. Pure `word_score()` for offline calibration.
- Everything tunable is in `services/engine/config/scoring.toml` (thresholds, weights, competitor inventory,
  accepted variants per accent, expected-phoneme rewrites). **No magic numbers in code.**

## Rules

- Any change to G2P, normalization, `scoring.toml` scoring params, or the acoustic model **must bump `scorer_version`**
  and keep `make test` green (golden tests in `tests/test_scoring_golden.py`).
- Claude never hears audio: pronunciation judgments come only from the local scorer (PRD §1.1).
- Claude calls live in `engine/llm`: Claude only explains the scorer's `candidate_issues`; `sanitize()` drops anything else.
  Prices and limits are in `app.toml [llm]`. Tests never reach the network (`make_ctx(llm=...)`, mock HTTP transport).
- Never log, print or commit API keys. The Anthropic key will live in macOS Keychain (`keyring`) from Phase 1.
- Verify current docs before using `anthropic`, `mlx-whisper`, `kokoro`, `torchaudio` APIs (they change).
- Code identifiers/comments in English; UI and user-facing explanations in Italian.

## Known limitations (from Phase 0)

- The acoustic model was trained on canonical (G2P) labels → partial **lexical prior**: subtle vowel errors
  (æ→ɛ, ɪ→i, full vowels instead of schwa) in common words are sometimes "corrected". Consonant errors (θ, ð, h) are robust.
- en-GB: the model is US-leaning. British variants are accepted via `equivalents."en-GB"`; rhoticity is not checked in en-GB.
- PyTorch + mlx-whisper `word_timestamps` in one process segfault (numba OpenMP): `engine/__init__.py` sets
  `NUMBA_THREADING_LAYER=workqueue`. Keep it, and keep the engine package imported before mlx_whisper.
- Disk is tight on this Mac (~12 GB free): models live in `~/.cache/huggingface`.
