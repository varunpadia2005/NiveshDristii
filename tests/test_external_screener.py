"""External screener and discovery use synthetic offline fixture values."""

import json
from datetime import datetime

import pandas as pd

from niveshdristi.explore.bulk import fetch_bulk, write_universe
from niveshdristi.services.external_store import (
    external_market_overview,
    read_external_watchlist,
    screen_stocks,
)
from niveshdristi.webapi import server


class Ticker:
    def __init__(self, closes, info):
        self.closes = closes
        self.info = info

    def history(self, **_kwargs):
        return pd.DataFrame({"Open": self.closes, "High": self.closes,
                             "Low": self.closes, "Close": self.closes,
                             "Volume": [10, 20, 30]},
                            index=[datetime(2025, 12, 1),
                                   datetime(2026, 6, 1), datetime(2026, 12, 1)])


def populate(store):
    samples = {
        "AAA.NS": Ticker([80, 90, 100], {"trailingPE": 10,
            "priceToBook": 2, "marketCap": 1000, "sector": "Example A",
            "fiftyTwoWeekLow": 80, "fiftyTwoWeekHigh": 100}),
        "BBB.NS": Ticker([100, 90, 80], {"trailingPE": 20,
            "priceToBook": None, "marketCap": 500, "sector": "Example A",
            "fiftyTwoWeekLow": 80, "fiftyTwoWeekHigh": 120}),
        "CCC.NS": Ticker([70, 70, 70], {"trailingPE": None,
            "marketCap": None, "sector": "Example B"}),
    }
    report = fetch_bulk(["AAA", "BBB", "CCC"], store,
                        fetcher=lambda symbol, _period: samples[symbol],
                        sleep=lambda _: None)
    assert report["ok"] == 3


def test_filters_nulls_sort_and_empty_state(tmp_path):
    assert screen_stocks(tmp_path)["total"] == 0
    populate(tmp_path)
    result = screen_stocks(tmp_path, {"trailingPE_min": 15})
    assert [row["symbol"] for row in result["rows"]] == ["BBB"]
    sorted_rows = screen_stocks(tmp_path, sort_by="trailingPE", descending=True)
    assert [row["symbol"] for row in sorted_rows["rows"]] == ["BBB", "AAA", "CCC"]
    assert sorted_rows["with_data"] == 3
    assert sorted_rows["rows"][2]["trailingPE"] is None
    assert sorted_rows["rows"][0]["return_1y"] is not None
    bucketed = screen_stocks(tmp_path, large_min=900, mid_min=600)
    assert [row["market_cap_bucket"] for row in bucketed["rows"]] == [
        "large", "small", None]


def test_market_movers_watchlist_universe_and_get_handler(tmp_path, monkeypatch):
    populate(tmp_path)
    overview = external_market_overview(tmp_path)
    assert overview["top_gainers"][0]["symbol"] == "AAA"
    assert overview["top_losers"][0]["symbol"] == "BBB"
    assert overview["most_active"][0]["volume"] == 30
    assert overview["fifty_two_week_highs"][0]["symbol"] == "AAA"
    assert read_external_watchlist(tmp_path) == []
    (tmp_path / "watchlist.json").write_text(
        json.dumps({"symbols": ["AAA", "BBB", "../bad"]}), encoding="utf-8")
    assert read_external_watchlist(tmp_path) == ["AAA", "BBB"]
    write_universe("nifty50", ["AAA", "BBB"], tmp_path)
    universe = json.loads((tmp_path / "universe_nifty50.json").read_text(encoding="utf-8"))
    assert universe["symbols"] == ["AAA", "BBB"]

    import niveshdristi.services.external_store as store_module

    monkeypatch.setattr(store_module, "external_store_dir", lambda: tmp_path)
    api = server.call_service("screener", "unused", None, None,
                              query="/api/screener?trailingPE_min=15&sort=trailingPE")
    assert [row["symbol"] for row in api["rows"]] == ["BBB"]
    assert server.call_service("external-watchlist", "unused", None, None)["symbols"] == [
        "AAA", "BBB"]
