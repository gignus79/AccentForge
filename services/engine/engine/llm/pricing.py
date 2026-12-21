"""Cost of a Claude call from its token usage and the price table in app.toml (PRD §4.5)."""

from __future__ import annotations

from engine.core.app_config import TokenPrice

_PER = 1_000_000


def cost_usd(
    price: TokenPrice,
    input_tokens: int,
    output_tokens: int,
    cache_read_tokens: int,
    cache_write_tokens: int,
) -> float:
    # input_tokens excludes the cached part: the API reports cache reads and writes separately.
    return (
        input_tokens * price.input
        + output_tokens * price.output
        + cache_read_tokens * price.cache_read
        + cache_write_tokens * price.cache_write
    ) / _PER
