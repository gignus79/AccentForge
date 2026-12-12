import os

import engine


def test_numba_threading_layer_safe_with_torch() -> None:
    # regression: numba's OpenMP layer + PyTorch in one process segfaults mlx-whisper word timestamps
    assert engine.__name__ == "engine"
    assert os.environ["NUMBA_THREADING_LAYER"] == "workqueue"
