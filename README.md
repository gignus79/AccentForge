# AccentForge

A macOS desktop app that helps Italian speakers train English pronunciation and fluency, in American
or British English. You read a sentence aloud, the app scores every sound on your Mac, shows which
ones to fix first and how to move your mouth to fix them, and lets you try again straight away.

*Un'app per Mac che allena la pronuncia inglese di chi parla italiano: leggi una frase, l'app valuta
ogni suono sul tuo computer, ti dice quali sistemare per primi e come, e ti fa riprovare subito.*

![AccentForge: the drill screen after an attempt](marketing/static/hero-en.png)

Project page, in Italian: <https://giorgiolovecchio.com/progetti-ai/accentforge>

## What it does

- **Drill.** Listen to a model voice, record yourself, get a score per word and per sound. The
  errors that matter most come first ("expected /θ/, heard /t/"), each with an articulation tip
  written for Italian speakers, minimal pairs to practise, and a single-word practice loop.
  Sentences come from a curated set grouped by sound, from your own text, or from Claude.
- **Conversation.** Role-play with a spoken partner: job interview, work meeting, travel,
  restaurant, small talk, or a scenario you describe. Every turn you speak is scored for
  pronunciation and reviewed for grammar and naturalness; the session ends with a summary and a
  practice set built on your weak sounds.
- **Progress.** Score and fluency trends, your weakest sounds with what you usually say instead,
  the full history with your recordings, and recovery sessions that target those sounds.
- **Sound guide.** An offline reference of the English sounds that Italian speakers find hard.

## How it works

```text
apps/desktop        Tauri 2 shell (Rust) + React UI; starts and stops the engine
services/engine     Python engine: FastAPI on 127.0.0.1, random port, per-session token
packages/contracts  TypeScript types generated from the engine's OpenAPI schema
```

| Job | Done by | Where |
| --- | --- | --- |
| Pronunciation scoring | wav2vec2 phoneme model + goodness-of-pronunciation on CTC likelihoods | on your Mac |
| Expected pronunciation (G2P) | espeak-ng through phonemizer | on your Mac |
| Model voice | Kokoro | on your Mac |
| Transcription and fluency | Whisper (MLX) | on your Mac |
| Explanations, conversation partner, generated sentences | Claude, with your own API key | Anthropic API |

**Your voice never leaves the computer.** Claude never receives audio: it gets the text and the
list of issues the local scorer found, and may only explain those. Without an API key, or without a
network, the drill still scores and colours every word and shows the built-in tips. The key is
stored in the macOS Keychain.

The scorer's design, parameters and limits are described in [CLAUDE.md](CLAUDE.md) and in the
Phase 0 documents under [docs/](docs/). Everything tunable lives in
[services/engine/config/](services/engine/config/). The product spec is
[20261127_AccentForge_PRD.md](20261127_AccentForge_PRD.md) (Italian).

## Run it

Requirements: an Apple Silicon Mac, [Homebrew](https://brew.sh), [uv](https://docs.astral.sh/uv/),
Node with pnpm, and a Rust toolchain. The app downloads its models (a few GB) from Hugging Face on
first use.

```bash
make setup     # espeak-ng, Python dependencies, npm dependencies
make dev       # the app, with hot reload
make build     # AccentForge.app (unsigned) in apps/desktop/src-tauri/target/release/bundle/macos
make install   # build, then copy the app to /Applications
```

The built app contains the engine's sources, not Python itself: on its first launch it uses `uv`
to install Python and the dependencies into `~/Library/Application Support/app.accentforge.desktop`
(a few minutes, needs the network). `uv` and `espeak-ng` must be installed
(`brew install uv espeak-ng`). The app is not signed or notarized.

To use Claude, add your Anthropic API key in Settings. You can set a monthly spending limit there;
the engine stops calling Claude when it is reached.

## Tests

```bash
make lint       # ruff, pyright, tsc, eslint, clippy
make test       # engine (pytest), UI logic (vitest), shell (cargo test)
make e2e        # every screen in Chromium and WebKit against a mocked engine:
                # usage flows, accessibility (axe, keyboard, targets, motion), reflow 320-1280 px
make e2e-real   # the real UI against the real engine and models, a synthetic voice as microphone
```

What is covered, the results, and what the tests do not tell are in
[docs/quality_report.md](docs/quality_report.md) (Italian).

## Status and limits

Working: drill, conversation, progress, sound guide, settings, model download, the packaged app.

Known limits:

- The acoustic model was trained on dictionary pronunciations, so subtle vowel errors in common
  words are sometimes "corrected" and missed. Consonant errors (th, h) are detected reliably.
- British English is supported through accepted variants; the model itself leans American, and
  rhoticity is not checked in British mode.
- Scoring thresholds are not calibrated on a large set of speakers
  (see [docs/phase0_decision.md](docs/phase0_decision.md)).
- Word stress and intonation are not scored.
- macOS on Apple Silicon only. The app bundle is unsigned and does not embed Python.
- The interface is in Italian.

## License

Copyright © Giorgio Lovecchio. All rights reserved: see [LICENSE](LICENSE). The code is public
to be read and evaluated; it is not open source.

Third-party components keep their own licenses, listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). The pronunciation dictionary step depends on
phonemizer and espeak-ng, which are GPL software; they are installed on the user's machine and are
not part of this repository.
