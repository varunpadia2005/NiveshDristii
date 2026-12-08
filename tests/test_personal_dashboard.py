"""Offline, hand-checked dashboard assembly and local-route guards."""

from __future__ import annotations

import io
import json
from contextlib import redirect_stdout
from datetime import UTC, datetime
from email.message import Message
from pathlib import Path
from typing import Any

import pytest

from niveshdristi.services.personal_dashboard import build_dashboard


def _store_stock(
    root: Path,
    symbol: str,
    closes: list[float],
    *,
    market_cap: int = 1_000,
    quote_type: str = "EQUITY",
) -> None:
    root.mkdir(parents=True, exist_ok=True)
    bars = [
        {
            "date": f"2026-12-{index + 1:02d}",
            "open": close,
            "high": close,
            "low": close,
            "close": close,
            "volume": 100,
        }
        for index, close in enumerate(closes)
    ]
    (root / f"{symbol}.csv").write_text(
        "date,open,high,low,close,volume\n"
        + "".join(
            f"{row['date']},{row['open']},{row['high']},{row['low']},"
            f"{row['close']},{row['volume']}\n"
            for row in bars
        ),
        encoding="utf-8",
    )
    (root / f"{symbol}_meta.json").write_text(
        json.dumps({"fetched_at": "2026-12-05T10:00:00+00:00"}), encoding="utf-8"
    )
    (root / f"{symbol}_fundamentals.json").write_text(
        json.dumps(
            {
                "marketCap": market_cap,
                "fetched_at": "2026-12-05T10:00:00+00:00",
            }
        ),
        encoding="utf-8",
    )
    (root / f"{symbol}_details.json").write_text(
        json.dumps(
            {
                "profile": {
                    "longName": f"Fixture {symbol}",
                    "sector": "Fixture sector",
                    "quoteType": quote_type,
                },
                "events": {"index": ["2026-07-01"], "columns": ["Dividends"], "data": [[2.0]]},
            }
        ),
        encoding="utf-8",
    )


def _store_intraday(root: Path, symbol: str, closes: list[float]) -> None:
    bars = [
        {"timestamp": f"2026-12-09T09:{15 + index:02d}:00+05:30", "close": close}
        for index, close in enumerate(closes)
    ]
    (root / f"{symbol}_1m.json").write_text(json.dumps({"bars": bars}), encoding="utf-8")


def test_dashboard_calculates_value_asset_class_and_dividend(tmp_path):
    user = tmp_path / "user"
    store = tmp_path / "store"
    now = datetime(2026, 12, 9, 10, tzinfo=UTC)
    _store_stock(store, "FIXTURE.NS", [100, 120, 96, 96, 115.2])
    _store_stock(store, "^NSEI", [1000, 1100, 990, 990, 1089], quote_type="INDEX")
    _store_intraday(store, "FIXTURE.NS", [100, 110])
    _store_intraday(store, "^NSEI", [1000, 1100])
    (user / "portfolio_Default.json").parent.mkdir(parents=True)
    (user / "portfolio_Default.json").write_text(
        json.dumps(
            {
                "portfolio": "Default",
                "source_name": "sample_export.csv",
                "imported_at": "2026-12-08T10:00:00+00:00",
                "holdings": [
                    {
                        "symbol": "FIXTURE.NS",
                        "quantity": 2,
                        "avg_cost": 90,
                        "purchase_date": "2025-01-01",
                    }
                ],
            }
        ),
        encoding="utf-8",
    )
    (user / "settings.json").write_text(
        json.dumps(
            {
                "display_name": "Test Investor",
                "cash_balance": 30,
            }
        ),
        encoding="utf-8",
    )
    (user / "analysis_policy.json").write_text(
        json.dumps(
            {
                "asset_class_thresholds": {"large_cap_min": 500, "mid_cap_min": 200},
                "asset_class_targets": {"Large cap": 100},
                "risk_free_rate_annual_pct": 4,
            }
        ),
        encoding="utf-8",
    )
    (user / "goals.json").write_text(
        json.dumps(
            {
                "goals": [
                    {
                        "name": "Fixture goal",
                        "target_amount": 400,
                        "target_date": "2027-12-09",
                        "share_pct": 50,
                        "monthly_contribution": 5,
                        "assumed_return_annual_pct": 4,
                    }
                ]
            }
        ),
        encoding="utf-8",
    )
    (store / "live_quotes.json").write_text(
        json.dumps(
            {
                "updated_epoch": now.timestamp(),
                "updated_at": now.isoformat(),
                "market_state": "Market closed",
                "quotes": [
                    {
                        "symbol": "FIXTURE.NS",
                        "last": 115.2,
                        "stale": False,
                        "freshness_label": "DELAYED / UNVERIFIED",
                        "source": "offline fixture",
                        "exchange_timestamp": now.isoformat(),
                    }
                ],
            }
        ),
        encoding="utf-8",
    )

    result = build_dashboard(user_dir=user, store=store, now=now)

    assert result["status"] == "ok"
    assert result["portfolio"]["source_file"] == "sample_export.csv"
    assert result["portfolio"]["row_count"] == 1
    assert result["user"]["display_name"] == "Test Investor"
    assert result["settings"]["cash_balance"] == 30
    assert result["settings"]["risk_free_rate_annual_pct"] == 4
    assert result["settings"]["settings_file"] == "settings.json"
    assert result["settings"]["manual_prices_file"] == "manual_prices.json"
    assert result["kpis"]["total_value"] == 260.4
    assert result["kpis"]["today_change"] == pytest.approx(38.4)
    assert result["kpis"]["cost_return_pct"] == pytest.approx((230.4 / 180 - 1) * 100)
    assert result["holdings"][0]["asset_class"] == "Large cap"
    assert result["holdings"][0]["sparkline"] == [100, 120, 96, 96, 115.2]
    assert result["allocation"]["classes"][0]["actual"] == pytest.approx(230.4 / 260.4 * 100)
    assert result["allocation"]["classes"][0]["drift_pp"] == pytest.approx(
        230.4 / 260.4 * 100 - 100
    )
    assert result["dividends"]["annual_estimate"] == 4
    assert result["dividends"]["label"] == "estimate from last 12 months, not guaranteed"
    assert result["performance"]["label"] == "current holdings backcast, not actual returns"
    assert result["performance"]["intraday_1d"]["series"][-1]["portfolio"] == pytest.approx(110)
    assert result["performance"]["events"] == []
    assert result["health"]["beta"] == pytest.approx(2)
    assert result["tax"]["holdings"][0]["term"] == "long-term"


def test_dashboard_unknown_values_stay_null_and_unmapped(tmp_path):
    user = tmp_path / "user"
    user.mkdir()
    (user / "portfolio_Default.json").write_text(
        json.dumps(
            {
                "portfolio": "Default",
                "holdings": [{"symbol": "UNKNOWN.NS", "quantity": 3}],
            }
        ),
        encoding="utf-8",
    )
    result = build_dashboard(
        user_dir=user, store=tmp_path / "store", now=datetime(2026, 12, 9, tzinfo=UTC)
    )
    assert result["holdings"][0]["price"] is None
    assert result["holdings"][0]["value"] is None
    assert result["holdings"][0]["asset_class"] is None
    assert result["allocation"]["unmapped"] == ["UNKNOWN.NS"]
    assert result["kpis"]["projected_annual_income"] is None
    assert result["dividends"]["next_payouts"] == []


def test_manual_prices_are_labelled_and_keep_as_of_age(tmp_path):
    user = tmp_path / "user"
    user.mkdir()
    (user / "portfolio_Default.json").write_text(
        json.dumps(
            {
                "portfolio": "Default",
                "holdings": [{"symbol": "BOND", "quantity": 5}],
            }
        ),
        encoding="utf-8",
    )
    (user / "manual_prices.json").write_text(
        json.dumps(
            {
                "prices": {
                    "BOND": {"price": 20, "as_of": "2026-12-01"},
                }
            }
        ),
        encoding="utf-8",
    )
    result = build_dashboard(
        user_dir=user, store=tmp_path / "store", now=datetime(2026, 12, 9, tzinfo=UTC)
    )
    assert result["holdings"][0]["price"] == 20
    assert result["holdings"][0]["freshness"] == "MANUAL"
    assert result["holdings"][0]["manual_price_age_days"] == 8


def test_empty_dashboard_does_not_invent_portfolio(tmp_path):
    result = build_dashboard(user_dir=tmp_path / "user", store=tmp_path / "store")
    assert result["status"] == "empty"
    assert result["portfolio"]["name"] is None
    assert result["kpis"]["total_value"] is None
    assert result["holdings"] == []


def test_dashboard_handler_guards_and_no_store(monkeypatch, tmp_path):
    import niveshdristi.webapi.server as server_module

    class FakeHandler(server_module.Handler):
        def __init__(self, headers: dict[str, str], loopback: bool):
            self.headers = Message()
            for key, value in headers.items():
                self.headers[key] = value
            self.path = "/api/portfolio/dashboard?portfolio=Default"
            self.client_address = ("127.0.0.1", 50000)
            self.wfile = io.BytesIO()
            self.captured: dict[str, Any] = {"headers": {}}
            self.loopback_only = loopback
            self.fund_base = ""

        def send_response(self, code: int, message: str | None = None) -> None:
            self.captured["status"] = code

        def send_header(self, keyword: str, value: str) -> None:
            self.captured["headers"][keyword] = value

        def end_headers(self) -> None:
            return

        def address_string(self) -> str:
            return "127.0.0.1"

    def request(headers: dict[str, str], *, loopback: bool = True):
        handler = FakeHandler(headers, loopback)
        handler.do_GET()
        return handler, handler.captured

    user = tmp_path / "user"
    user.mkdir()
    (user / "portfolio_Default.json").write_text(
        json.dumps(
            {
                "portfolio": "Default",
                "holdings": [],
            }
        ),
        encoding="utf-8",
    )
    monkeypatch.setenv("NDR_USER_DATA_DIR", str(user))
    _, allowed = request({"Host": "127.0.0.1:8000", "Origin": "http://localhost:3000"})
    assert allowed["status"] == 200
    assert allowed["headers"]["Cache-Control"] == "no-store"
    _, bad_host = request({"Host": "attacker.example"})
    assert bad_host["status"] == 403
    _, bad_origin = request({"Host": "localhost", "Origin": "http://attacker.example"})
    assert bad_origin["status"] == 403
    _, lan = request({"Host": "localhost"}, loopback=False)
    assert lan["status"] == 404

    handler, _ = request({"Host": "localhost"})
    handler._private_dashboard_request = True
    handler._last_status = 200
    output = io.StringIO()
    with redirect_stdout(output):
        handler.log_message(
            '"%s" %s %s', "GET /api/portfolio/dashboard?portfolio=private-name HTTP/1.1", 200, "-"
        )
    assert "portfolio=private-name" not in output.getvalue()
    assert "portfolio/dashboard 200" in output.getvalue()
