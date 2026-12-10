"""Atomic display bridge tests use a temporary store and fake quotes."""

import json
from datetime import datetime

import pandas as pd

from niveshdristi.explore.live import LiveQuoteRefresher, live_refresh_loop
from niveshdristi.markets.context import profile_timezone
from niveshdristi.services.external_store import read_live_snapshot

MARKET_TZ = profile_timezone()


class Ticker:
    fast_info = {"previous_close": 99}

    def history(self, **_kwargs):
        return pd.DataFrame({"Close": [100], "Open": [99], "High": [101],
                             "Low": [98], "Volume": [7]})


def test_atomic_snapshot_round_trip(tmp_path, monkeypatch):
    import niveshdristi.explore.live as live

    replaced = []
    real_replace = live.os.replace

    def capture(source, target):
        raw = source.read_text(encoding="utf-8")
        assert json.loads(raw)["quotes"][0]["symbol"] == "AAA"
        replaced.append((source, target))
        real_replace(source, target)

    monkeypatch.setattr(live.os, "replace", capture)
    now = datetime(2026, 12, 7, 10, tzinfo=MARKET_TZ)
    refresher = LiveQuoteRefresher(lambda _: Ticker(), lambda: now,
                                   lambda: 0.0, lambda _: None,
                                   snapshot_store=tmp_path)
    refresher.get(["AAA"])
    refresher.refresh_once()
    assert len(replaced) == 1
    assert replaced[0][1] == tmp_path / "live_quotes.json"
    result = read_live_snapshot(["AAA"], tmp_path, now_epoch=now.timestamp())
    assert result["status"] == "ok"
    assert result["quotes"][0]["last"] == 100
    assert result["quotes"][0]["source"].startswith("Yahoo Finance")


def test_reader_missing_empty_corrupt_schema_and_stale(tmp_path):
    path = tmp_path / "live_quotes.json"
    assert read_live_snapshot(["AAA"], tmp_path)["status"] == "no live feed"
    for content in ("", "{bad", "[]", '{"quotes": "bad"}',
                    '{"quotes": [], "updated_epoch": "bad"}'):
        path.write_text(content, encoding="utf-8")
        assert read_live_snapshot(["AAA"], tmp_path)["status"] == "no live feed"
    payload = {"quotes": [{"symbol": "AAA", "last": 100}],
               "updated_epoch": 100.0, "updated_at": "test timestamp",
               "market_state": "Session hours", "source": "Yahoo Finance",
               "freshness_label": "DELAYED / UNVERIFIED"}
    path.write_text(json.dumps(payload), encoding="utf-8")
    assert read_live_snapshot(["AAA"], tmp_path, now_epoch=110)["stale"] is False
    assert read_live_snapshot(["AAA"], tmp_path, now_epoch=116)["stale"] is True
    assert read_live_snapshot(["BBB"], tmp_path, now_epoch=110)["quotes"] == []


def test_foreground_cadence_and_rate_limit(tmp_path):
    now = datetime(2026, 12, 7, 10, tzinfo=MARKET_TZ)
    waits = []

    def sleep(seconds):
        waits.append(seconds)
        if len(waits) >= 2:
            raise KeyboardInterrupt

    def limited(_symbol):
        raise RuntimeError("429 rate limit")

    refresher = LiveQuoteRefresher(limited, lambda: now, lambda: 0.0,
                                   lambda _: None, snapshot_store=tmp_path)
    live_refresh_loop(refresher, ["AAA"], sleep)
    assert waits == [5, 60]
    closed = datetime(2026, 12, 6, 10, tzinfo=MARKET_TZ)
    closed_waits = []

    def stop_after_one(seconds):
        closed_waits.append(seconds)
        raise KeyboardInterrupt

    closed_refresher = LiveQuoteRefresher(lambda _: Ticker(), lambda: closed,
                                         lambda: 0.0, lambda _: None)
    live_refresh_loop(closed_refresher, ["AAA"], stop_after_one)
    assert closed_waits == [60]


def test_ui_and_services_have_no_transport_imports():
    from pathlib import Path

    root = Path(__file__).resolve().parent.parent / "src" / "niveshdristi"
    forbidden = ("import urllib", "from urllib", "import requests",
                 "import httpx", "import socket", "import subprocess")
    for package in ("ui", "services"):
        for path in (root / package).rglob("*.py"):
            text = path.read_text(encoding="utf-8")
            assert not any(item in text for item in forbidden), path
