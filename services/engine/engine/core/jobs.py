"""Single-lane queue for heavy ML work (PRD §2.2).

Inference runs one job at a time on a dedicated worker thread, never on the asyncio event loop,
so HTTP requests (health, settings) stay responsive while a model loads or scores.
"""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from concurrent.futures import Future, ThreadPoolExecutor


class HeavyJobQueue:
    def __init__(self) -> None:
        self._pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="engine-ml")

    def submit[T](self, fn: Callable[[], T]) -> Future[T]:
        return self._pool.submit(fn)

    async def run[T](self, fn: Callable[[], T]) -> T:
        return await asyncio.wrap_future(self.submit(fn))

    def shutdown(self) -> None:
        self._pool.shutdown(wait=False, cancel_futures=True)
