# AccentForge

English pronunciation and fluency trainer for Italian speakers (en-US / en-GB), macOS Apple Silicon.
The audio pipeline is 100% local; Claude is only used for text coaching (from Phase 1).

Spec: [20261127_AccentForge_PRD.md](20261127_AccentForge_PRD.md) · Conventions: [CLAUDE.md](CLAUDE.md)

## Phase 0: phonetic spike

```bash
make setup                 # espeak-ng + Python deps (uv)
make test                  # unit + golden tests
make fixtures              # Kokoro reference audio (already in the repo)
make record ACCENT=en-US   # record your 40 clips (interactive)
make spike                 # writes docs/phase0_report.md
make score TEXT="I think the bird is here" WAV=my.wav
```
