"""Socket-free quote route logic for the stdlib web API."""

from __future__ import annotations

from datetime import UTC, datetime
from urllib.parse import parse_qs, urlparse

from niveshdristi.quotes.errors import NoProviderConfiguredError
from niveshdristi.quotes.registry import QuoteProviderRegistry, provider_registry
from niveshdristi.quotes.service import QuoteService


class QuotesRoute:
    """Direct route handler; transport and CORS remain in the existing API."""

    def __init__(self, registry: QuoteProviderRegistry = provider_registry) -> None:
        self.registry = registry
        self._provider = None
        self._service: QuoteService | None = None

    def get(self, query: str, *, client_id: str = "server") -> dict[str, object]:
        provider = self.registry.get_real()
        if provider is None:
            raise NoProviderConfiguredError("no real provider configured")
        if provider is not self._provider:
            self._provider = provider
            self._service = QuoteService(provider)
        assert self._service is not None
        values = parse_qs(urlparse(query).query)
        symbols_raw = values.get("symbols", [""])[0]
        symbols = [symbol.strip() for symbol in symbols_raw.split(",") if symbol.strip()]
        exchange = values.get("exchange", ["NSE"])[0].strip().upper()
        quotes = self._service.get_quotes(symbols, exchange, client_id=client_id)
        return {
            "quotes": [quote.to_dict(self._service.redactor) for quote in quotes],
            "exchange": exchange,
            "market_open": self._service.is_market_open(exchange, datetime.now(UTC)),
        }


quote_route = QuotesRoute()


def get_quotes(query: str, *, client_id: str = "server") -> dict[str, object]:
    return quote_route.get(query, client_id=client_id)
