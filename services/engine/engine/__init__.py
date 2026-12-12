"""AccentForge local engine."""

import os

# mlx-whisper computes word timestamps with numba-compiled DTW. numba's default OpenMP
# threading layer segfaults when PyTorch (wav2vec2 scorer) is loaded in the same process.
# Must be set before numba is first imported.
os.environ.setdefault("NUMBA_THREADING_LAYER", "workqueue")
