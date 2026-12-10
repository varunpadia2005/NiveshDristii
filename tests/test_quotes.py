"""Deterministic, socket-free tests for the provider-neutral quote layer."""

from __future__ import annotations

import json
from datetime import UTC, datetime

import pytest

from niveshdristi.quotes import (
    AuthError,
    FakeQuoteProvider,
    QuoteService,
    RateLimitedError,
    Redactor,
    SymbolValidationError,
    validate_symbols,
)


class TestQuoteValidation:
    def test_accepts_normalized_symbols(self):
        assert validate_symbols(["reliance", "M&M"]) == ["RELIANCE", "M&M"]

    @pytest.mark.parametrize("symbol", ["", "TOO-LONG-TOO-LONG-TOO-LONG", "RELIANCE.NS", "A B"])
    def test_rejects_invalid_symbol(self, symbol):
        with pytest.raises(SymbolValidationError):
            validate_symbols([symbol])

    def test_rejects_more_than_50_symbols(self):
        with pytest.raises(SymbolValidationError, match="50"):
            validate_symbols([f"S{i}" for i in range(51)])

    def test_rejects_empty_request(self):
        with pytest.raises(SymbolValidationError):
            validate_symbols([])


class TestQuoteCache:
    def test_cache_hits_until_three_second_ttl_then_expires(self):
        now = [0.0]
        provider = FakeQuoteProvider()
        service = QuoteService(provider, clock=lambda: now[0])

        first = service.get_quotes(["TEST"], "NSE")
        second = service.get_quotes(["TEST"], "NSE")
        now[0] = 3.01
        third = service.get_quotes(["TEST"], "NSE")

        assert provider.calls == 2
        assert first == second
        assert third[0].fetched_at > first[0].fetched_at

    def test_cache_is_per_symbol_and_exchange(self):
        provider = FakeQuoteProvider()
        service = QuoteService(provider, clock=lambda: 0.0)
        service.get_quotes(["TEST"], "NSE")
        service.get_quotes(["TEST"], "BSE")
        assert provider.calls == 2


class TestQuoteRateLimiter:
    def test_limit_uses_injected_clock_and_resets_after_window(self):
        now = [10.0]
        provider = FakeQuoteProvider()
        service = QuoteService(
            provider, clock=lambda: now[0], rate_limit=2, rate_window=5.0,
        )
        service.get_quotes(["A"], "NSE", client_id="client")
        service.get_quotes(["B"], "NSE", client_id="client")
        with pytest.raises(RateLimitedError):
            service.get_quotes(["C"], "NSE", client_id="client")
        now[0] = 15.01
        assert service.get_quotes(["C"], "NSE", client_id="client")

    def test_limits_are_separate_by_client(self):
        service = QuoteService(FakeQuoteProvider(), rate_limit=1)
        service.get_quotes(["A"], "NSE", client_id="one")
        assert service.get_quotes(["A"], "NSE", client_id="two")


class TestQuoteRedaction:
    def test_provider_error_scrubs_exact_and_url_encoded_secrets_everywhere(self):
        secret = "sample-key/with+symbols"

        class BrokenProvider:
            name = "broken"
            freshness_is_realtime_documented = False

            def get_quotes(self, symbols, exchange):
                raise AuthError(f"bad key {secret}; escaped {secret.replace('/', '%2F')}")

            def is_market_open(self, exchange, at):
                return False

        service = QuoteService(BrokenProvider(), redactor=Redactor([secret]))
        with pytest.raises(AuthError) as caught:
            service.get_quotes(["TEST"], "NSE")

        payload = caught.value.to_payload(Redactor([secret]))
        encoded = "sample-key%2Fwith%2Bsymbols"
        assert secret not in str(caught.value)
        assert encoded not in str(caught.value)
        assert secret not in json.dumps(payload)
        assert encoded not in json.dumps(payload)
        assert "[REDACTED]" in json.dumps(payload)

    def test_redacts_exception_and_json_strings(self):
        secret = "sample-token-987654"
        redactor = Redactor([secret])
        safe = redactor.redact_exception(RuntimeError(f"upstream {secret}"))
        safe_json = redactor.redact_json(json.dumps({"error": secret}))
        assert secret not in str(safe)
        assert secret not in safe_json


class TestFreshnessHonesty:
    def test_fake_quotes_are_explicitly_synthetic(self):
        quote = QuoteService(FakeQuoteProvider()).get_quotes(["TEST"], "NSE")[0]
        assert "SYNTHETIC" in quote.freshness_label
        assert quote.source == "fake"

    def test_live_label_requires_provider_documentation_flag(self):
        class MislabelledProvider:
            name = "unknown"
            freshness_is_realtime_documented = False

            def get_quotes(self, symbols, exchange):
                from niveshdristi.quotes import Quote

                return [Quote(
                    symbol=symbols[0], exchange=exchange, last=1.0,
                    change=0.0, change_pct=0.0, open=1.0, high=1.0,
                    low=1.0, prev_close=1.0, volume=1,
                    exchange_timestamp=None,
                    fetched_at=datetime.now(UTC), source="unknown",
                    freshness_label="Live",
                )]

            def is_market_open(self, exchange, at):
                return False

        from niveshdristi.quotes import UpstreamError

        with pytest.raises(UpstreamError, match="freshness"):
            QuoteService(MislabelledProvider()).get_quotes(["TEST"], "NSE")


def test_symbol_count_limit_is_not_affected_by_duplicates():
    assert len(validate_symbols(["A"] * 50)) == 50
