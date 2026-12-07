"""Direct, socket-free tests for quotes API route logic."""

from __future__ import annotations

from urllib.parse import urlencode

import pytest

from niveshdristi.quotes import (
    FakeQuoteProvider,
    NoProviderConfiguredError,
    QuoteProviderRegistry,
    SymbolValidationError,
)
from niveshdristi.webapi.quotes import QuotesRoute


def test_route_returns_typed_no_provider_error_without_adapter():
    route = QuotesRoute(QuoteProviderRegistry())
    with pytest.raises(NoProviderConfiguredError, match="no real provider configured"):
        route.get("symbols=TEST&exchange=NSE")


def test_route_returns_quote_payload_with_registered_provider():
    registry = QuoteProviderRegistry()
    registry.register(FakeQuoteProvider())
    route = QuotesRoute(registry)
    query = "?" + urlencode({"symbols": "TEST,ABC", "exchange": "NSE"})
    result = route.get(query)
    assert [row["symbol"] for row in result["quotes"]] == ["TEST", "ABC"]
    assert result["market_open"] is False
    assert "SYNTHETIC" in result["quotes"][0]["freshness_label"]


def test_route_maps_validation_to_typed_quote_error():
    registry = QuoteProviderRegistry()
    registry.register(FakeQuoteProvider())
    route = QuotesRoute(registry)
    with pytest.raises(SymbolValidationError) as caught:
        route.get("symbols=BAD.NS&exchange=NSE")
    assert caught.value.status_code == 400
