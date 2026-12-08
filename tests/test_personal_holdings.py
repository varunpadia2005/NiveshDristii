"""Offline tests for private local holdings import."""

from __future__ import annotations

import json

from niveshdristi.services.personal_holdings import parse_holdings, save_import


def test_import_maps_tolerant_headers_and_multiple_portfolios(tmp_path, monkeypatch):
    monkeypatch.setattr("niveshdristi.services.names_view.load_names", lambda: {})
    source = tmp_path / "positions.csv"
    source.write_text(
        "Ticker,Net Qty,Average Price,Account\nRELIANCE,5,1200,Long\nTCS,2,3000,Core\n",
        encoding="utf-8",
    )
    parsed = parse_holdings(source)
    assert set(parsed["portfolios"]) == {"Long", "Core"}
    assert parsed["portfolios"]["Long"][0]["symbol"] == "RELIANCE.NS"
    assert parsed["unparsed_rows"] == []


def test_generic_mapping_and_unparsed_rows_are_reported_without_contents(tmp_path, monkeypatch):
    monkeypatch.setattr("niveshdristi.services.names_view.load_names", lambda: {})
    source = tmp_path / "custom.csv"
    source.write_text("Scrip Name,Units\nINFY,3\nBROKEN,nope\n", encoding="utf-8")
    parsed = parse_holdings(source, {"symbol": "Scrip Name", "quantity": "Units"})
    assert parsed["unparsed_rows"] == [3]
    assert parsed["portfolios"]["Default"][0]["symbol"] == "INFY.NS"


def test_saved_import_history_contains_counts_not_holdings(tmp_path):
    parsed = {"portfolios": {"Personal": [{"symbol": "TCS.NS", "quantity": 2,
                                              "avg_cost": None, "purchase_date": None}]},
              "unparsed_rows": []}
    result = save_import(parsed, "broker-export.csv", tmp_path)
    history = json.loads((tmp_path / "import_history.json").read_text(encoding="utf-8"))
    assert result["holding_count"] == 1
    assert history[0]["source_name"] == "broker-export.csv"
    assert "holdings" not in history[0]
