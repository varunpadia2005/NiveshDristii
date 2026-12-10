"""Validated quote retrieval, cache, provider errors and server rate limit."""

from __future__ import annotations

from collections import deque
from collections.abc import Callable
from datetime import datetime

from niveshdristi.quotes.errors import (
    QuoteError,
    RateLimitedError,
    UnknownSymbolError,
    UpstreamError,
)
from niveshdristi.quotes.models import Quote, validate_symbols
from niveshdristi.quotes.provider import QuoteProvider
from niveshdristi.quotes.redaction import Redactor


class QuoteRateLimiter:
    """Fixed-window server-side limiter with injectable monotonic clock."""

    def __init__(self, limit: int = 60, window: float = 60.0,
                 clock: Callable[[], float] | None = None) -> None:
        if limit < 1 or window <= 0:
            raise ValueError("rate limit and window must be positive")
        self.limit = limit
        self.window = window
        self.clock = clock or __import__("time").monotonic
        self._events: dict[str, deque[float]] = {}

    def check(self, key: str = "server") -> None:
        now = self.clock()
        events = self._events.setdefault(key, deque())
        while events and now - events[0] >= self.window:
            events.popleft()
        if len(events) >= self.limit:
            raise RateLimitedError(retry_after=max(0.0, self.window - (now - events[0])))
        events.append(now)


class QuoteService:
    def __init__(self, provider: QuoteProvider, *, ttl: float = 3.0,
                 clock: Callable[[], float] | None = None,
                 rate_limit: int = 60, rate_window: float = 60.0,
                 redactor: Redactor | None = None) -> None:
        if ttl < 0:
            raise ValueError("cache ttl must be non-negative")
        self.provider = provider
        self.ttl = ttl
        self.clock = clock or __import__("time").monotonic
        self.rate_limiter = QuoteRateLimiter(
            rate_limit, rate_window, clock=self.clock,
        )
        self.redactor = redactor or Redactor.from_environment()
        self._cache: dict[tuple[str, str], tuple[float, Quote]] = {}

    def get_quotes(self, symbols: list[str] | tuple[str, ...], exchange: str,
                   *, client_id: str = "server") -> list[Quote]:
        normalized = validate_symbols(symbols)
        if not exchange or not exchange.strip():
            raise UpstreamError("exchange is required")
        self.rate_limiter.check(client_id)
        now = self.clock()
        result: dict[str, Quote] = {}
        missing: list[str] = []
        for symbol in normalized:
            cached = self._cache.get((exchange.upper(), symbol))
            if cached and now - cached[0] < self.ttl:
                result[symbol] = cached[1]
            else:
                missing.append(symbol)
        if missing:
            try:
                fetched = self.provider.get_quotes(missing, exchange.upper())
            except QuoteError as exc:
                raise exc.sanitized(self.redactor) from None
            except Exception as exc:
                safe = self.redactor.redact_text(str(exc))
                raise UpstreamError(safe).sanitized(self.redactor) from None
            by_symbol = {quote.symbol: quote for quote in fetched}
            absent = [symbol for symbol in missing if symbol not in by_symbol]
            if absent:
                raise UnknownSymbolError(
                    f"provider returned no quote for {', '.join(absent)}"
                )
            for symbol in missing:
                quote = by_symbol[symbol]
                if quote.exchange.upper() != exchange.upper():
                    raise UpstreamError("provider returned a quote for the wrong exchange")
                freshness = quote.freshness_label.casefold()
                claims_live = "live" in freshness and "not live" not in freshness
                if (claims_live and
                        not self.provider.freshness_is_realtime_documented):
                    raise UpstreamError(
                        "provider freshness label claims Live without documented real-time data"
                    )
                safe_quote = Quote(**self.redactor.redact_value(
                    quote.to_dict(self.redactor)
                ))
                self._cache[(exchange.upper(), symbol)] = (now, safe_quote)
                result[symbol] = safe_quote
        return [result[symbol] for symbol in normalized]

    def is_market_open(self, exchange: str, at: datetime) -> bool:
        """Delegate market-hours knowledge to the configured provider.

        The fake provider always returns False. A real adapter must base this
        on its documented exchange clock/calendar; this service invents none.
        """
        try:
            return bool(self.provider.is_market_open(exchange, at))
        except Exception as exc:
            raise UpstreamError(
                self.redactor.redact_text(str(exc)),
                "market-hours status is unavailable; quote polling is paused",
            ) from None
