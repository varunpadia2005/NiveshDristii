"""Offline checks for the display-only intraday cache."""

from __future__ import annotations

import json
from datetime import datetime

import pandas as pd
import pytest

from niveshdristi.explore.live import INTRADAY_RANGES, LiveQuoteRefresher, intraday_limit
from niveshdristi.markets.context import profile_timezone

MARKET_TZ = profile_timezone()


@pytest.mark.parametrize(
    ("range_name", "interval", "period"),
    [("1D", "1m", "1d"), ("1W", "5m", "5d"), ("1M", "30m", "1mo")],
)
def test_intraday_ranges_map_to_yfinance_windows(range_name, interval, period):
    assert INTRADAY_RANGES[range_name] == (interval, period)
    assert intraday_limit(interval, period) == (interval, period)


def test_intraday_rejects_yfinance_bar_limit():
    with pytest.raises(ValueError, match="does not support"):
        intraday_limit("1m", "1mo")


def test_market_closed_response_and_cache_write_are_atomic(tmp_path, monkeypatch):
    now = datetime(2026, 12, 12, 12, 0, tzinfo=MARKET_TZ)  # Saturday
    monkeypatch.setattr("niveshdristi.explore.live.market_state", lambda _: "Market closed")

    class FakeTicker:
        def history(self, *, period, interval):
            assert (period, interval) == ("1d", "1m")
            index = pd.DatetimeIndex([datetime(2026, 12, 11, 10, 0, tzinfo=MARKET_TZ)])
            return pd.DataFrame(
                [{"Open": 10, "High": 12, "Low": 9, "Close": 11, "Volume": 100}],
                index=index,
            )

    refresher = LiveQuoteRefresher(
        fetcher=lambda _: FakeTicker(), now=lambda: now, snapshot_store=tmp_path
    )
    response = refresher.get_intraday("RELIANCE", "1D")

    saved = tmp_path / "RELIANCE_1m.json"
    assert response["market_state"] == "Market closed"
    assert response["closed_last_session"] is True
    assert response["bars"][0]["close"] == 11
    assert json.loads(saved.read_text(encoding="utf-8"))["bars"] == response["bars"]
    assert not list(tmp_path.glob("*.tmp"))


def test_intraday_ttl_cache_skips_fetch_until_expired(tmp_path):
    current = [datetime(2026, 12, 12, 12, 0, tzinfo=MARKET_TZ)]
    calls = []

    class FakeTicker:
        def history(self, *, period, interval):
            calls.append((period, interval))
            index = pd.DatetimeIndex([datetime(2026, 12, 11, 10, 0, tzinfo=MARKET_TZ)])
            return pd.DataFrame(
                [{"Open": 10, "High": 12, "Low": 9, "Close": 11, "Volume": 100}],
                index=index,
            )

    refresher = LiveQuoteRefresher(fetcher=lambda _: FakeTicker(), now=lambda: current[0],
                                   snapshot_store=tmp_path)
    first = refresher.get_intraday("TCS", "1W")
    second = refresher.get_intraday("TCS", "1W")
    assert first["cache_hit"] is False
    assert second["cache_hit"] is True
    assert len(calls) == 1

    current[0] = current[0].replace(minute=6)
    third = refresher.get_intraday("TCS", "1W")
    assert third["cache_hit"] is False
    assert len(calls) == 2

