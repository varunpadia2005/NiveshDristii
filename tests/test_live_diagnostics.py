"""Offline regression checks for live quote freshness and feed diagnostics."""

import json
from datetime import datetime

import pandas as pd
import pytest

from niveshdristi.explore.live import (
    LiveQuoteRefresher,
    _safe_symbols,
    live_quotes,
    write_heartbeat,
)
from niveshdristi.markets.context import profile_timezone

MARKET_TZ = profile_timezone()
NOW = datetime(2026, 12, 8, 10, tzinfo=MARKET_TZ)


class Ticker:
    fast_info = {"previous_close": 99}

    def history(self, **_kwargs):
        return pd.DataFrame(
            {"Close": [100], "Open": [99], "High": [101],
             "Low": [98], "Volume": [7]},
            index=pd.DatetimeIndex([NOW]),
        )


def test_feed_can_publish_more_than_api_request_cap(tmp_path, monkeypatch):
    monkeypatch.setenv("NDR_EXPLORE_DIR", str(tmp_path))
    assert live_quotes.snapshot_store == tmp_path
    feed = LiveQuoteRefresher(lambda _: Ticker(), lambda: NOW,
                              lambda: 0.0, lambda _: None,
                              cap=50, snapshot_store=tmp_path)
    symbols = [f"A{index:02d}" for index in range(26)]
    feed.get(symbols)
    feed.refresh_once()
    payload = json.loads((tmp_path / "live_quotes.json").read_text(encoding="utf-8"))
    assert len(payload["quotes"]) == 26


def test_bse_mapping_timestamp_and_typed_invalid_symbol():
    requested = []

    def fetcher(symbol):
        requested.append(symbol)
        return Ticker()

    feed = LiveQuoteRefresher(fetcher, lambda: NOW, lambda: 0.0, lambda _: None)
    feed.get(["500325.BO"])
    feed.refresh_once()
    row = feed.get(["500325.BO"])["quotes"][0]
    assert requested == ["500325.BO"]
    assert row["exchange_timestamp"] == NOW.isoformat()
    with pytest.raises(ValueError, match="invalid symbol"):
        _safe_symbols(["BAD.NAME"], 25)


def test_error_redaction_and_heartbeat(tmp_path, monkeypatch):
    monkeypatch.setenv("NDR_QUOTES_API_KEY", "TEST-SECRET-123")

    def broken(_symbol):
        raise OSError("failed with TEST-SECRET-123")

    feed = LiveQuoteRefresher(broken, lambda: NOW, lambda: 0.0, lambda _: None,
                              snapshot_store=tmp_path)
    feed.get(["AAA"])
    feed.refresh_once()
    write_heartbeat(tmp_path, feed, 1)
    result = (tmp_path / "feed_heartbeat.json").read_text(encoding="utf-8")
    quote = feed.get(["AAA"])["quotes"][0]
    assert "TEST-SECRET-123" not in result
    assert "TEST-SECRET-123" not in quote["error"]
    assert "[REDACTED]" in result
