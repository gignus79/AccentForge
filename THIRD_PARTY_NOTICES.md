# Third-party notices

AccentForge is built on the software and models below. None of them is included in this
repository: package managers (`uv`, `pnpm`, `cargo`, Homebrew) and the Hugging Face Hub download
them on the machine that builds or runs the app. Each keeps its own licence, which is the
authoritative text; the names here are the ones the packages declare.

The audio files under `services/engine/tests/fixtures/audio/` were generated with Kokoro for the
tests. They are synthetic voices, not recordings of people.

## Components under the GPL

| Component | Licence | Used for |
| --- | --- | --- |
| [phonemizer](https://github.com/bootphon/phonemizer) | GPL-3.0-or-later | Python interface to espeak-ng |
| [espeak-ng](https://github.com/espeak-ng/espeak-ng) | GPL-3.0-or-later | expected pronunciation of the text (G2P) |

Both run on the user's machine and are reached only through the `G2P` interface in
`services/engine/engine/phonetics/g2p.py`, so that they can be replaced. Distributing a packaged
application that includes them, or a closed-source product that depends on them, has licensing
consequences that need a legal review first (see §9 of the product spec). This file is not legal
advice.

## Models

| Model | Licence | Used for |
| --- | --- | --- |
| [facebook/wav2vec2-lv-60-espeak-cv-ft](https://huggingface.co/facebook/wav2vec2-lv-60-espeak-cv-ft) | Apache-2.0 | phoneme recognition for scoring |
| [hexgrad/Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) | Apache-2.0 | model voice |
| [mlx-community/whisper-large-v3-turbo](https://huggingface.co/mlx-community/whisper-large-v3-turbo) (OpenAI Whisper) | MIT | transcription and fluency |
| [spaCy en_core_web_sm](https://github.com/explosion/spacy-models) | MIT | English text processing for the voice |

## Engine (Python)

| Package | Licence |
| --- | --- |
| PyTorch | BSD-3-Clause and others (see its licence file) |
| torchaudio | BSD |
| transformers, huggingface-hub | Apache-2.0 |
| MLX, mlx-whisper | MIT |
| kokoro, misaki | Apache-2.0 |
| numpy | BSD-3-Clause and others |
| numba | BSD |
| soundfile | BSD-3-Clause |
| spaCy | MIT |
| FastAPI, pydantic, SQLModel, Alembic, keyring | MIT |
| uvicorn, psutil | BSD-3-Clause |
| python-multipart | Apache-2.0 |
| anthropic (Anthropic SDK) | Apache-2.0 |

## Desktop app

| Package | Licence |
| --- | --- |
| Tauri | Apache-2.0 OR MIT |
| React, React DOM | MIT |
| Tailwind CSS | MIT |
| Vite | MIT |
| openapi-fetch | MIT |
| TypeScript | Apache-2.0 |

## Development and tests only

Playwright (Apache-2.0), axe-core for Playwright (MPL-2.0), Vitest (MIT), ESLint (MIT),
ruff (MIT), pyright (MIT), pytest (MIT).

The complete, pinned dependency lists are `services/engine/uv.lock`, `pnpm-lock.yaml` and
`apps/desktop/src-tauri/Cargo.lock`.

## Service

Explanations, the conversation partner and generated sentences use the Anthropic API with the
user's own key, under Anthropic's terms. AccentForge is not affiliated with Anthropic.
