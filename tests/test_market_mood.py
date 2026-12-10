import json
from datetime import datetime

import pandas as pd
import pytest

from niveshdristi.explore.bulk import fetch_bulk, read_fundamentals
from niveshdristi.explore.service import _write_cache
from niveshdristi.markets.context import default_profile
from niveshdristi.services.external_store import _stored_market_mood, screen_stocks
from niveshdristi.services.personal_dashboard import _dividends


class IndexTicker:
    info: dict = {}

    def history(self, **kwargs):
        return pd.DataFrame(
            {"Open": [10, 20, 30], "High": [10, 20, 30], "Low": [10, 20, 30],
             "Close": [10, 20, 30], "Volume": [1, 1, 1]},
            index=[datetime(2026, 1, day) for day in (1, 2, 3)],
        )


def test_store_yahoo_accepts_profile_volatility_index(tmp_path):
    index_symbol = default_profile().volatility_index_symbol
    calls = []
    report = fetch_bulk(
        [index_symbol], tmp_path,
        fetcher=lambda symbol, period: (calls.append(symbol) or IndexTicker()),
        sleep=lambda _: None,
    )

    assert report["ok"] == 1
    assert calls == [index_symbol]
    assert read_fundamentals(index_symbol, tmp_path)["source"].startswith("Yahoo Finance")
    assert screen_stocks(tmp_path)["total"] == 0


def test_market_mood_uses_stored_index_percentile_and_universe_breadth(tmp_path):
    _write_cache(
        tmp_path, default_profile().volatility_index_symbol,
        [{"date": f"2026-01-0{day}", "open": value, "high": value,
          "low": value, "close": value, "volume": 1}
         for day, value in zip((1, 2, 3), (10, 20, 30), strict=True)],
        default_profile().volatility_index_symbol, "2026-01-03T00:00:00+00:00",
    )
    (tmp_path / "universe_nifty50.json").write_text(
        json.dumps({"symbols": ["AAA", "BBB", "CCC"]}), encoding="utf-8"
    )
    result = _stored_market_mood(tmp_path, [
        {"symbol": "AAA", "change_pct": 1},
        {"symbol": "BBB", "change_pct": -1},
        {"symbol": "CCC", "change_pct": 0},
    ])

    assert result["advancers"] == 1
    assert result["decliners"] == 1
    assert result["volatility_percentile"] == 100
    assert result["value"] == pytest.approx((100 / 3 + 0) / 2)
    assert result["label"] == "indicator, not a prediction"


def test_market_mood_is_unavailable_without_required_stored_inputs(tmp_path):
    result = _stored_market_mood(tmp_path, [])

    assert result["status"] == "INSUFFICIENT DATA"
    assert result["value"] is None
    assert result["advancers"] is None
    assert result["volatility_percentile"] is None


def test_dividend_daily_history_keeps_actual_event_dates_and_amounts():
    result = _dividends(
        {"details": {"events": {
            "columns": ["Dividends"],
            "data": [[1.5], [2.0]],
            "index": ["2026-01-05", "2026-02-06"],
        }}},
        quantity=4,
        today=datetime(2026, 3, 1).date(),
    )

    assert result[0] == 14
    assert result[3] == [
        {"date": "2026-01-05", "amount": 6},
        {"date": "2026-02-06", "amount": 8},
    ]
