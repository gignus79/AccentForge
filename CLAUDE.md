# AccentForge

Desktop app (macOS, Apple Silicon) for Italian speakers to train English pronunciation and fluency (en-US / en-GB).
The spec is `20261127_AccentForge_PRD.md`: read §0 (binding decisions) and the current phase in §10 before writing code.

## Status

- **Phase 0** (phonetic spike): **GO** on 2026-12-12. Why, and known limits: `docs/phase0_decision.md`.
  Report: `docs/phase0_report.md`. `scoring.toml` was deliberately left uncalibrated (40 clips are too few).
- **Phases 1-3** (PRD §10): built. Drill end-to-end, conversation/role-play over a WebSocket, per-phoneme
  detail, fluency, full persistence, weak-sound analytics, recovery sessions, offline sound guide.
- **Phase 4**: partly built. Done: text import split into sentences, hands-free stop on silence (level
  based, not a VAD model), the packaged app (`make build`). Not done: word stress and intonation, a
  standalone Python inside the bundle, signing and notarization, the licence question of PRD §9.
- The app opens on a **Home** screen (summary widgets, set-up check); the logo leads back to it. A banner
  reminds a missing API key on every screen that does not already explain it.
- What is tested, and what is not: `docs/quality_report.md`. Claude features have only run against mocks
  so far (no API key was available during development).

## Commands (from repo root)

- `make setup`: espeak-ng + `uv sync` in `services/engine` + `pnpm install`
- `make dev`: the desktop app (Tauri 2 + Vite); the Rust shell starts the engine with `uv run engine`
- `make lint`: ruff + pyright (strict on `engine/phonetics`, `engine/core`) + tsc/eslint + clippy
- `make test`: pytest + vitest + cargo test. `make test-fast`: pytest without `slow` (loads the acoustic model, ~20 s)
- `make e2e` (`ARGS="drill --project=webkit"`): Playwright suites in `apps/desktop/e2e` on a mocked engine
  (`e2e/fixtures/mockEngine.ts`), Chromium and WebKit. First time: `pnpm exec playwright install`.
- `make e2e-real`: the real UI against the real engine and models, a Kokoro fixture as the microphone;
  the engine it starts reads no Keychain (`PYTHON_KEYRING_BACKEND` null), so a saved key is never used
- `make screenshots`: reference screenshots of every screen into `marketing/screenshots`;
  then `node marketing/build.mjs` rebuilds the marketing assets
- `make build`: unsigned `AccentForge.app` with the engine sources as resources (`tauri.bundle.conf.json`);
  on first launch uv installs the environment into the app's data folder. `make install`: copy to /Applications
- `make contracts`: regenerate `packages/contracts` (TS types) and `e2e/fixtures/guide.json` after changing
  any Pydantic API model or `phoneme_tips.toml`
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

## Recording (apps/desktop/src/audio)

- The microphone is captured raw (no AGC). `VoiceActivity` (`wav.ts`) finds the voice **relative to the
  background of the recording itself**, never against a fixed level: the Mac's input volume can be very low.
  Speech starts 12 dB above it and is followed down to 6 dB; a burst under 150 ms (a trackpad click) is not speech.
  It drives the hands-free stop, the level meter and the "not heard" messages (shown by the UI, nothing uploaded).
- A recording where a voice was heard is peak-normalised in the browser before upload, so the engine's
  `min_peak_dbfs` gate (`app.toml`) and the scorer see a normal level. The engine is unchanged by this.
- The chosen input lives in localStorage (`devices.ts`), found again by label when its id changes; the
  engine's `microphone_device_id` setting is not used. All thresholds are in `AUDIO` (`src/config.ts`).

## Rules

- Any change to G2P, normalization, `scoring.toml` scoring params, or the acoustic model **must bump `scorer_version`**
  and keep `make test` green (golden tests in `tests/test_scoring_golden.py`).
- Claude never hears audio: pronunciation judgments come only from the local scorer (PRD §1.1).
- Claude calls live in `engine/llm`: Claude only explains the scorer's `candidate_issues`; `sanitize()` drops anything else.
  Prices and limits are in `app.toml [llm]`. Tests never reach the network (`make_ctx(llm=...)`, mock HTTP transport).
- Never log, print or commit API keys. The Anthropic key lives in the macOS Keychain (`keyring`).
- User recordings (`tests/fixtures/audio/*_ok_*`, `*_err_*`) are personal voice data: git-ignored, never committed.
  Tests and manual runs use a scratch `ACCENTFORGE_DATA_DIR`, never the real data folder.
- Verify current docs before using `anthropic`, `mlx-whisper`, `kokoro`, `torchaudio` APIs (they change).
- Code identifiers/comments in English; UI and user-facing explanations in Italian.
- UI: design tokens `--af-*` in `apps/desktop/src/index.css`, constants in `src/config.ts`. The brand is a green
  gradient: brand fills use the `bg-brand-gradient` utility (`--af-brand-from` → `--af-brand-to`), flat `--af-brand`
  only where a gradient cannot be drawn; `marketing/src/af.css` and `marketing/lib/brand.mjs` mirror the tokens. Score state is never
  colour alone (icon + label). Every raw `<button>`/`<a>`/`<summary>` sets `tabIndex={TAB_STOP}` (`src/lib/a11y.ts`):
  WebKit, which is what the Tauri window runs, skips them in the Tab order otherwise. Dialogs are native `<dialog>`.

## Known limitations (from Phase 0)

- The acoustic model was trained on canonical (G2P) labels → partial **lexical prior**: subtle vowel errors
  (æ→ɛ, ɪ→i, full vowels instead of schwa) in common words are sometimes "corrected". Consonant errors (θ, ð, h) are robust.
- en-GB: the model is US-leaning. British variants are accepted via `equivalents."en-GB"`; rhoticity is not checked in en-GB.
- PyTorch + mlx-whisper `word_timestamps` in one process segfault (numba OpenMP): `engine/__init__.py` sets
  `NUMBA_THREADING_LAYER=workqueue`. Keep it, and keep the engine package imported before mlx_whisper.
- Models live in `~/.cache/huggingface` (a few GB); the packaged app's environment (about 1.4 GB) lives in
  `~/Library/Application Support/app.accentforge.desktop/engine`.
