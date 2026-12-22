# rustup was installed with --no-modify-path: make finds cargo even if the shell profile does not.
# (macOS make 3.81 only applies this to recipes run through the shell, e.g. `cd dir && cargo ...`.)
export PATH := $(HOME)/.cargo/bin:$(PATH)

ENGINE := services/engine
UV := cd $(ENGINE) && env -u VIRTUAL_ENV uv run
ACCENT ?= en-US
ARGS ?=

.PHONY: help setup lint lint-py lint-ui format types contracts test test-py test-ui test-fast e2e e2e-real screenshots build install fixtures spike calibrate record score engine dev

DESKTOP := apps/desktop

help:
	@echo "make setup      install system + Python deps (espeak-ng, uv sync)"
	@echo "make lint       ruff check + format check + pyright"
	@echo "make test       all tests (slow ones load the acoustic model)"
	@echo "make test-fast  unit tests only"
	@echo "make e2e        browser tests of the whole UI (usage, accessibility, responsive) on a mocked engine"
	@echo "make e2e-real   the real UI against the real engine, a synthetic voice as microphone (needs the models)"
	@echo "make screenshots  reference screenshots of every screen -> marketing/screenshots"
	@echo "make build      the macOS app bundle (unsigned) -> apps/desktop/src-tauri/target/release/bundle"
	@echo "make install    build, then copy AccentForge.app to /Applications"
	@echo "make fixtures   generate Kokoro reference / synthetic-error audio"
	@echo "make record     guided recording of user fixtures (ACCENT=en-US|en-GB)"
	@echo "make spike      Phase 0 go/no-go report -> docs/phase0_report.md"
	@echo "make calibrate  spike + offline threshold sweep"
	@echo "make score TEXT='...' WAV=path [ACCENT=en-GB]"
	@echo "make engine     run the local backend alone (prints ENGINE_READY port/token)"
	@echo "make dev        run the desktop app (Tauri + Vite; starts the engine itself)"
	@echo "make contracts  regenerate the TS types from the engine's OpenAPI schema"

setup:
	@command -v espeak-ng >/dev/null || brew install espeak-ng
	cd $(ENGINE) && env -u VIRTUAL_ENV uv sync
	pnpm install

lint: lint-py lint-ui

lint-ui:
	cd $(DESKTOP) && pnpm lint
	cd $(DESKTOP)/src-tauri && cargo clippy -q -- -D warnings

lint-py: types
	$(UV) ruff check engine tests ../../scripts
	$(UV) ruff format --check engine tests ../../scripts

format:
	$(UV) ruff format engine tests ../../scripts
	$(UV) ruff check --fix engine tests ../../scripts

types:
	$(UV) pyright

test: test-py test-ui

test-py:
	$(UV) pytest -q -W ignore

test-ui:
	cd $(DESKTOP) && pnpm test
	cd $(DESKTOP)/src-tauri && cargo test -q

# Chromium and WebKit (the engine of the app's window). First time: pnpm exec playwright install.
e2e:
	cd $(DESKTOP) && pnpm e2e $(ARGS)

e2e-real:
	cd $(DESKTOP) && AF_REAL_ENGINE=1 pnpm e2e real-engine --project=chromium

screenshots:
	cd $(DESKTOP) && AF_SHOTS_DIR=$(CURDIR)/marketing/screenshots pnpm e2e screenshots

# The app bundle ships a copy of the engine sources (no tests, no caches); uv builds their
# environment on the user's Mac at the first launch. tauri.bundle.conf.json adds them as resources.
# The path remap keeps the build machine's home folder out of the binary.
ENGINE_STAGE := $(DESKTOP)/src-tauri/resources/engine
APP_BUNDLE := $(DESKTOP)/src-tauri/target/release/bundle/macos/AccentForge.app

build:
	rm -rf $(ENGINE_STAGE)
	mkdir -p $(ENGINE_STAGE)
	rsync -a --exclude '__pycache__' --exclude '*.pyc' services/engine/engine services/engine/config $(ENGINE_STAGE)/
	cp services/engine/pyproject.toml services/engine/uv.lock $(ENGINE_STAGE)/
	cd $(DESKTOP) && RUSTFLAGS="--remap-path-prefix=$(HOME)=~" pnpm tauri build --config src-tauri/tauri.bundle.conf.json $(ARGS)

install: build
	rm -rf /Applications/AccentForge.app
	cp -R $(APP_BUNDLE) /Applications/

# TS types from the OpenAPI schema, plus the sound guide the browser tests serve (the real one).
contracts:
	pnpm contracts
	$(UV) python -c "from engine.api.routes_history import GuideResponse; from engine.phonetics.tips import default_tips; c = default_tips(); print(GuideResponse(tips=c.tip, insertions=c.insertion).model_dump_json(indent=1))" > $(DESKTOP)/e2e/fixtures/guide.json

dev:
	cd $(DESKTOP) && pnpm tauri dev

test-fast:
	$(UV) pytest -q -W ignore -m "not slow"

fixtures:
	$(UV) python ../../scripts/make_kokoro_fixtures.py $(ARGS)

record:
	$(UV) python ../../scripts/record_fixtures.py --accent $(ACCENT) $(ARGS)

spike:
	$(UV) python ../../scripts/evaluate_spike.py --asr $(ARGS)

calibrate:
	$(UV) python ../../scripts/evaluate_spike.py --calibrate $(ARGS)

score:
	$(UV) python ../../scripts/score.py --pretty --accent $(ACCENT) --text "$(TEXT)" --wav "$(abspath $(WAV))"

engine:
	$(UV) engine $(ARGS)
