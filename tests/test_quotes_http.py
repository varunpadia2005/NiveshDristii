"""Synthetic transport fixtures: no sockets or real credentials."""

import copy
import json
from datetime import UTC, datetime

import pytest

from niveshdristi.quotes.errors import AuthError, RateLimitedError, UpstreamError
from niveshdristi.quotes.http_adapter import (
    CAP,
    ConfigurationError,
    HttpQuoteProvider,
    ValidatedRequest,
    example_profile,
    validate_profile,
)
from niveshdristi.quotes.service import QuoteService


def profile():
    p = example_profile()
    p.update(
        provider_name="synthetic-vendor",
        base_url="https://synthetic.invalid",
        quote_path_template="/quotes/{symbols}",
        docs_url="https://synthetic.invalid/docs",
    )
    p["auth"]["name"] = "X-Key"
    p["mapping"] = {key: "data." + key for key in p["mapping"]}
    p["mapping"].update(symbol="symbol", list_path="rows")
    p["rate_limit"]["min_interval_s"] = 0
    return p


def body():
    return json.dumps(
        {
            "rows": [
                {
                    "symbol": "NSE:" + symbol,
                    "data": {
                        "last": 100 + i,
                        "change": i,
                        "change_pct": i,
                        "open": 99,
                        "high": 105,
                        "low": 95,
                        "prev_close": 100,
                        "volume": 1000,
                        "exchange_timestamp": "2026-12-07T10:00:00+05:30",
                    },
                }
                for i, symbol in enumerate(["AAA", "BBB", "CCC"])
            ]
        }
    ).encode()


def test_three_symbols_mapping_auth_cache_and_timestamps(monkeypatch):
    monkeypatch.setenv("NDR_QUOTES_API_KEY", "synthetic-secret/value")
    calls = []

    def sender(req):
        calls.append(req)
        assert req.headers["X-Key"] == "synthetic-secret/value"
        return 200, {}, body()

    service = QuoteService(HttpQuoteProvider(profile(), sender=sender), clock=lambda: 0)
    rows = service.get_quotes(["AAA", "BBB", "CCC"], "NSE")
    assert [r.last for r in rows] == [100, 101, 102]
    assert rows[0].exchange_timestamp.utcoffset().total_seconds() == 19800
    assert service.get_quotes(["AAA"], "NSE")[0] == rows[0]
    assert len(calls) == 1


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("base_url", "http://synthetic.invalid"),
        ("method", "POST"),
        ("extra", True),
        ("quote_path_template", "//evil/{symbol}"),
        ("exchange_default", "UNKNOWN"),
        ("symbol_format", "{oops}"),
    ],
)
def test_invalid_profiles(field, value):
    p = profile()
    p[field] = value
    with pytest.raises(ConfigurationError):
        validate_profile(p)


def test_host_allowlist():
    with pytest.raises(ConfigurationError):
        ValidatedRequest("https://other.invalid/quotes", {}, "synthetic.invalid").validate()


def test_auth_redacted_and_response_cap(monkeypatch):
    monkeypatch.setenv("NDR_QUOTES_API_KEY", "synthetic-secret/value")
    provider = HttpQuoteProvider(
        profile(), sender=lambda _: (401, {}, b"synthetic-secret/value synthetic-secret%2Fvalue")
    )
    with pytest.raises(AuthError) as caught:
        provider.get_quotes(["AAA"], "NSE")
    assert "synthetic-secret" not in str(caught.value)
    provider = HttpQuoteProvider(profile(), sender=lambda _: (200, {}, b"x" * (CAP + 1)))
    with pytest.raises(UpstreamError, match="1 MB"):
        provider.get_quotes(["AAA"], "NSE")


def test_missing_fields_and_rate_limit(monkeypatch):
    monkeypatch.setenv("NDR_QUOTES_API_KEY", "synthetic-placeholder")
    p = profile()
    provider = HttpQuoteProvider(p, sender=lambda _: (200, {}, b"{}"))
    with pytest.raises(UpstreamError):
        provider.get_quotes(["AAA"], "NSE")
    p = copy.deepcopy(p)
    p["rate_limit"]["min_interval_s"] = 10
    provider = HttpQuoteProvider(p, sender=lambda _: (200, {}, body()), clock=lambda: 0)
    provider.get_quotes(["AAA", "BBB", "CCC"], "NSE")
    with pytest.raises(RateLimitedError):
        provider.get_quotes(["AAA"], "NSE")
    assert not provider.is_market_open("NSE", datetime.now(UTC))
