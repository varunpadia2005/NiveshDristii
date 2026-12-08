"""Optional Yahoo sections and read-only stock response use fake ticker data."""

from datetime import datetime

import pandas as pd

from niveshdristi.explore.bulk import fetch_bulk
from niveshdristi.services.external_store import read_external_stock
from niveshdristi.webapi import server


class FakeTicker:
    info = {"trailingPE": 12.5, "sector": "Example sector",
            "industry": "Example industry", "faceValue": None}
    financials = pd.DataFrame({"2026-03-31": [100, 20]},
                              index=["Total Revenue", "Net Income"])
    quarterly_financials = pd.DataFrame()
    balance_sheet = pd.DataFrame()
    quarterly_balance_sheet = pd.DataFrame()
    cashflow = pd.DataFrame()
    quarterly_cashflow = pd.DataFrame()
    institutional_holders = pd.DataFrame()
    insider_transactions = pd.DataFrame()
    recommendations = pd.DataFrame()
    actions = pd.DataFrame()
    news = [{"title": "Synthetic test headline"}]

    def history(self, **_kwargs):
        return pd.DataFrame({"Open": [99], "High": [102], "Low": [98],
                             "Close": [100], "Volume": [123]},
                            index=[datetime(2026, 1, 2)])


def test_optional_details_are_stored_without_filling_nulls(tmp_path, monkeypatch):
    report = fetch_bulk(["AAA"], tmp_path, fetcher=lambda *_: FakeTicker(),
                        sleep=lambda _: None)
    assert report["ok"] == 1
    result = read_external_stock("AAA", tmp_path)
    assert result is not None
    assert result["history"]["bars"][0]["close"] == 100
    assert result["fundamentals"]["trailingPE"] == 12.5
    assert result["fundamentals"]["bookValue"] is None
    assert result["details"]["profile"]["sector"] == "Example sector"
    assert result["details"]["profile"]["faceValue"] is None
    assert result["details"]["financials"]["income_yearly"]["index"] == [
        "Total Revenue", "Net Income"]
    assert result["details"]["financials"]["income_quarterly"] is None
    assert result["details"]["news"][0]["title"] == "Synthetic test headline"
    assert result["details"]["source"].startswith("Yahoo Finance via yfinance")

    import niveshdristi.services.external_store as store_module

    monkeypatch.setattr(store_module, "external_store_dir", lambda: tmp_path)
    api = server.call_service("external-stock", "unused", None, None,
                              query="/api/external-stock?symbol=AAA")
    assert api["history"]["bars"][0]["volume"] == 123


def test_missing_optional_sections_and_missing_stock(tmp_path):
    class Partial(FakeTicker):
        info = {}
        news = None

    fetch_bulk(["BBB"], tmp_path, fetcher=lambda *_: Partial(), sleep=lambda _: None)
    result = read_external_stock("BBB", tmp_path)
    assert result is not None
    assert result["fundamentals"]["priceToBook"] is None
    assert result["details"]["news"] is None
    assert read_external_stock("MISSING", tmp_path) is None
