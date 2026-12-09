"""Offline contracts for stored external stock data."""

from datetime import datetime

import pandas as pd
import pytest

from niveshdristi.explore.bulk import fetch_bulk, read_fundamentals
from niveshdristi.services.external_store import (
    ExternalStoreError,
    read_external_stock,
)
from niveshdristi.webapi import server


class FakeTicker:
    info = {"trailingPE": 12.5}

    def history(self, **_kwargs):
        return pd.DataFrame(
            {"Open": [99], "High": [102], "Low": [98], "Close": [100], "Volume": [123]},
            index=[datetime(2026, 1, 2)],
        )


def test_suffixes_write_files_that_the_readers_resolve(tmp_path):
    provider_symbols: list[str] = []

    def fetcher(symbol, _period):
        provider_symbols.append(symbol)
        return FakeTicker()

    report = fetch_bulk(
        ["AAA.NS", "BBB.BO", "^NSEI"], tmp_path,
        fetcher=fetcher, sleep=lambda _: None,
    )

    assert report["ok"] == 3
    assert provider_symbols == ["AAA.NS", "BBB.BO", "^NSEI"]
    assert (tmp_path / "AAA.csv").is_file()
    assert (tmp_path / "BBB.BO.csv").is_file()
    assert (tmp_path / "^NSEI.csv").is_file()
    assert read_external_stock("aaa.ns", tmp_path) is not None
    assert read_external_stock("BBB.BO", tmp_path) is not None
    assert read_external_stock("^NSEI", tmp_path) is not None
    facts_nse = read_fundamentals("AAA.NS", tmp_path)
    facts_bse = read_fundamentals("BBB.BO", tmp_path)
    assert facts_nse is not None
    assert facts_nse["trailingPE"] == 12.5
    assert facts_bse is not None
    assert facts_bse["trailingPE"] == 12.5


def test_missing_stock_is_a_typed_no_data_result(tmp_path, monkeypatch):
    monkeypatch.setattr(
        "niveshdristi.services.external_store.external_store_dir", lambda: tmp_path,
    )

    result = server.call_service(
        "external-stock", "unused", None, None,
        query="/api/external-stock?symbol=aaa",
    )

    assert result["available"] is False
    assert result["code"] == "no_stored_data"
    assert result["symbol"] == "AAA"
    assert result["history"]["bars"] == []
    assert result["fundamentals"] is None


def test_malformed_stock_is_not_misreported_as_missing(tmp_path):
    (tmp_path / "AAA.csv").write_text(
        "date,open,high,low,close,volume\n2026-01-02,1,2,0,1,3\n",
        encoding="utf-8",
    )
    (tmp_path / "AAA_meta.json").write_text("{", encoding="utf-8")

    with pytest.raises(ExternalStoreError, match="malformed"):
        read_external_stock("AAA", tmp_path)
