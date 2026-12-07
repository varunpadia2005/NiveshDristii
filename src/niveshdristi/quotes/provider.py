"""Provider protocol and deterministic synthetic quote source."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Protocol

from niveshdristi.quotes.models import Quote


class QuoteProvider(Protocol):
    name: str
    freshness_is_realtime_documented: bool

    def get_quotes(self, symbols: Sequence[str], exchange: str) -> Sequence[Quote]: ...

    def is_market_open(self, exchange: str, at: datetime) -> bool: ...


class FakeQuoteProvider:
    """Stable, explicitly synthetic quotes for tests and CLI demonstrations."""

    name = "fake"
    freshness_is_realtime_documented = False

    def __init__(self, clock=None) -> None:
        self._clock = clock or (lambda: datetime.now(UTC))
        self.calls = 0

    def get_quotes(self, symbols: Sequence[str], exchange: str) -> list[Quote]:
        self.calls += 1
        fetched_at = self._clock()
        rows: list[Quote] = []
        for symbol in symbols:
            # This deterministic arithmetic is a test fixture, not market data.
            seed = sum((index + 1) * ord(char) for index, char in enumerate(symbol))
            last = float(50 + seed % 500)
            change = float((seed % 21) - 10)
            previous = last - change
            rows.append(Quote(
                symbol=symbol, exchange=exchange, last=last, change=change,
                change_pct=(change / previous * 100) if previous else 0.0,
                open=last - 1.0, high=last + 2.0, low=last - 2.0,
                prev_close=previous, volume=seed % 100_000,
                exchange_timestamp=None, fetched_at=fetched_at, source=self.name,
                freshness_label="SYNTHETIC TEST DATA — NOT LIVE",
            ))
        return rows

    def is_market_open(self, exchange: str, at: datetime) -> bool:
        del exchange, at
        return False
