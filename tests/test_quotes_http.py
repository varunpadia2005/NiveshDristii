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


@pytest.mark.parametrize(
    ("section", "value"),
    [
        ("auth", None),
        ("batch", []),
        ("mapping", {}),
        ("rate_limit", {"min_interval_s": -1, "max_per_minute": 1}),
        ("errors", {}),
        ("calendar", "bad"),
        ("base_url", 42),
    ],
)
def test_malformed_shapes_are_typed(section, value):
    p = profile()
    p[section] = value
    with pytest.raises(ConfigurationError):
        validate_profile(p)


@pytest.mark.parametrize(
    ("status", "kind"),
    [
        (401, AuthError),
        (403, AuthError),
        (429, RateLimitedError),
        (
            404,
            __import__(
                "niveshdristi.quotes.errors", fromlist=["UnknownSymbolError"]
            ).UnknownSymbolError,
        ),
        (500, UpstreamError),
    ],
)
def test_http_error_mapping(monkeypatch, status, kind):
    monkeypatch.setenv("NDR_QUOTES_API_KEY", "synthetic-placeholder")
    provider = HttpQuoteProvider(profile(), sender=lambda _: (status, {}, b"synthetic error"))
    with pytest.raises(kind):
        provider.get_quotes(["AAA"], "NSE")


@pytest.mark.parametrize("style", ["comma", "repeated", "single"])
@pytest.mark.parametrize("auth_kind", ["header", "query", "bearer"])
def test_batch_styles_and_auth_placement(monkeypatch, style, auth_kind):
    from urllib.parse import parse_qs, urlsplit

    monkeypatch.setenv("NDR_QUOTES_API_KEY", "synthetic-only/value")
    p = profile()
    p["batch"]["style"] = style
    p["auth"]["kind"] = auth_kind
    calls = []

    def sender(req):
        calls.append(req)
        if auth_kind == "query":
            assert parse_qs(urlsplit(req.url).query)["X-Key"] == ["synthetic-only/value"]
        else:
            assert (
                req.headers["X-Key"]
                == ("Bearer " if auth_kind == "bearer" else "") + "synthetic-only/value"
            )
        rows = json.loads(body())["rows"]
        if style == "single":
            rows = [rows[len(calls) - 1]]
        if style == "repeated":
            assert parse_qs(urlsplit(req.url).query)["symbols"] == ["NSE:AAA", "NSE:BBB", "NSE:CCC"]
        return 200, {}, json.dumps({"rows": rows}).encode()

    rows = HttpQuoteProvider(p, sender=sender).get_quotes(["AAA", "BBB", "CCC"], "NSE")
    assert [r.last for r in rows] == [100, 101, 102]
    assert len(calls) == (3 if style == "single" else 1)


def test_json_pointers_calendar_and_token_expired(monkeypatch):
    from niveshdristi.quotes.errors import TokenExpiredError

    monkeypatch.setenv("NDR_QUOTES_API_KEY", "synthetic-placeholder")
    p = profile()
    p["mapping"] = {k: "/" + v.replace(".", "/") for k, v in p["mapping"].items()}
    p["calendar"] = [
        {
            "exchange": "NSE",
            "opens_at": "2026-12-07T09:00:00+05:30",
            "closes_at": "2026-12-07T16:00:00+05:30",
        }
    ]
    provider = HttpQuoteProvider(p, sender=lambda _: (200, {}, body()))
    assert len(provider.get_quotes(["AAA", "BBB", "CCC"], "NSE")) == 3
    assert provider.is_market_open("NSE", datetime.fromisoformat("2026-12-07T12:00:00+05:30"))
    p["errors"]["token_expired_marker"] = "expired"
    provider = HttpQuoteProvider(p, sender=lambda _: (401, {}, b"expired"))
    with pytest.raises(TokenExpiredError):
        provider.get_quotes(["AAA"], "NSE")
