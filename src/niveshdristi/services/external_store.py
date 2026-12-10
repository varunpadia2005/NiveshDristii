"""Pure read-only access to external Explorer CSV and JSON files."""

from __future__ import annotations

import csv
import json
import math
import os
import time
from datetime import date, timedelta
from pathlib import Path


class ExternalStoreError(ValueError):
    """A stored company file exists but cannot be read as valid data."""


def external_store_dir() -> Path:
    from niveshdristi.markets.store_paths import explore_store_dir

    return explore_store_dir()


def read_external_stock(symbol: str, store: Path | None = None) -> dict | None:
    from niveshdristi.markets.context import valid_market_symbol

    symbol = symbol.strip().upper()
    if not valid_market_symbol(symbol):
        return None
    target = store or external_store_dir()
    stored_symbol = symbol[:-3] if symbol.endswith(".NS") else symbol
    csv_path = target / f"{stored_symbol}.csv"
    meta_path = target / f"{stored_symbol}_meta.json"
    facts_path = target / f"{stored_symbol}_fundamentals.json"
    details_path = target / f"{stored_symbol}_details.json"
    if not csv_path.is_file() or not meta_path.is_file():
        return None
    try:
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        with csv_path.open(encoding="utf-8", newline="") as handle:
            bars = []
            for row in csv.DictReader(handle):
                bars.append({
                    "date": row["date"],
                    "open": float(row["open"]) if row["open"] not in ("", "None") else None,
                    "high": float(row["high"]) if row["high"] not in ("", "None") else None,
                    "low": float(row["low"]) if row["low"] not in ("", "None") else None,
                    "close": float(row["close"]),
                    "volume": int(float(row["volume"])) if row["volume"] else 0,
                })
        facts = json.loads(facts_path.read_text(encoding="utf-8")) if facts_path.exists() else None
        details = (json.loads(details_path.read_text(encoding="utf-8"))
                   if details_path.exists() else None)
    except FileNotFoundError:
        return None
    except (OSError, ValueError, KeyError, TypeError, csv.Error) as exc:
        raise ExternalStoreError(
            f"stored company data is malformed for {symbol} ({type(exc).__name__})"
        ) from exc
    if not isinstance(meta, dict) or not isinstance(facts, (dict, type(None))):
        raise ExternalStoreError(f"stored company data is malformed for {symbol}")
    if not isinstance(details, (dict, type(None))):
        raise ExternalStoreError(f"stored company details are malformed for {symbol}")
    return {"history": {"bars": bars, "meta": meta},
            "fundamentals": facts, "details": details}


def read_live_snapshot(symbols: list[str], store: Path | None = None,
                       now_epoch: float | None = None) -> dict:
    """Read a complete display snapshot or a clean no-feed result."""
    empty: dict[str, object] = {"quotes": [], "status": "no live feed", "age_s": None,
             "stale": True, "market_state": "not available",
             "source": "Yahoo Finance via yfinance, unverified, possibly delayed",
             "updated_at": None, "freshness_label": "DELAYED / UNVERIFIED"}
    path = (store or external_store_dir()) / "live_quotes.json"
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(payload, dict) or not isinstance(payload.get("quotes"), list):
            return empty
        if not isinstance(payload.get("updated_epoch"), (int, float)):
            return empty
        if not isinstance(payload.get("market_state"), str):
            return empty
        rows = payload["quotes"]
        if any(not isinstance(row, dict) or not isinstance(row.get("symbol"), str)
               for row in rows):
            return empty
        age = max(0.0, (time.time() if now_epoch is None else now_epoch)
                  - payload["updated_epoch"])
        stale_after = 75 if payload["market_state"] == "Market closed" else 15
        stale = age > stale_after
        selected = set(symbols)
        matched = [row for row in rows if row["symbol"] in selected]
        missing = sorted(selected - {row["symbol"] for row in matched})
        return {"quotes": matched, "missing_symbols": missing,
                "status": "no live feed" if stale else "ok",
                "age_s": round(age), "stale": stale,
                "market_state": payload["market_state"],
                "source": payload.get("source", empty["source"]),
                "updated_at": payload.get("updated_at"),
                "freshness_label": payload.get("freshness_label", empty["freshness_label"])}
    except (OSError, ValueError, TypeError):
        return empty


def read_feed_status(store: Path | None = None, now_epoch: float | None = None) -> dict:
    """Read the feed heartbeat without opening a socket or inspecting a process."""
    path = (store or external_store_dir()) / "feed_heartbeat.json"
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(data, dict):
            return _empty_feed_status("heartbeat must be a JSON object")
        epoch = data.get("updated_epoch")
        if not isinstance(epoch, (int, float)):
            return _empty_feed_status("heartbeat timestamp is invalid")
        age = max(0, round((time.time() if now_epoch is None else now_epoch)
                           - epoch))
        return {"state": "stale" if age > 75 else "running recently",
                "age_s": age, "pid": data.get("pid"),
                "last_error": data.get("last_error"),
                "next_retry_s": data.get("next_retry_s"),
                "market_state": data.get("market_state"),
                "symbol_count": data.get("symbol_count")}
    except (OSError, ValueError, TypeError):
        return _empty_feed_status("feed_heartbeat.json missing or invalid")


def _empty_feed_status(reason: str) -> dict:
    return {"state": "not running", "age_s": None, "pid": None,
            "last_error": reason, "next_retry_s": None,
            "market_state": "not available", "symbol_count": 0}


def read_health_status(fund_base: str | Path | None = None,
                       store: Path | None = None) -> dict:
    """Combine local store, feed and environment diagnostics; no networking."""
    from datetime import datetime

    from niveshdristi.markets.context import market_state, profile_timezone

    target = store or external_store_dir()
    now = datetime.now(profile_timezone())
    files = []
    try:
        for path in sorted(target.iterdir()):
            if path.is_file():
                age = max(0, round(time.time() - path.stat().st_mtime))
                files.append({"name": path.name, "age_s": age, "bytes": path.stat().st_size})
    except OSError:
        pass
    snapshot = read_live_snapshot([], target)
    feed = read_feed_status(target)
    last_bar = max((path.stat().st_mtime for path in target.glob("*_meta.json")),
                   default=None)
    user_root = Path(os.environ.get("LOCALAPPDATA", str(Path.home())))
    return {"explore_dir": str(target),
            "fund_base": str(fund_base or os.environ.get("NDR_FUND_BASE", "")),
            "user_dir": str(user_root / "NiveshDristi" / "user"),
            "ist_now": now.isoformat(), "market_state": market_state(now),
            "live_snapshot_age_s": snapshot.get("age_s"),
            "stock_data_age_s": (None if last_bar is None else
                                  max(0, round(time.time() - last_bar))),
            "live_snapshot_stale": snapshot.get("stale", True),
            "live_symbol_count": len(snapshot.get("quotes", [])),
            "feed": feed, "files": files}


def _period_return(bars: list[dict], days: int) -> float | None:
    if len(bars) < 2:
        return None
    try:
        target = date.fromisoformat(bars[-1]["date"]) - timedelta(days=days)
        first = next((bar for bar in bars
                      if date.fromisoformat(bar["date"]) >= target), None)
        if first is None or first is bars[-1] or not first["close"]:
            return None
        return (float(bars[-1]["close"]) / float(first["close"]) - 1) * 100
    except (KeyError, ValueError, TypeError, ZeroDivisionError):
        return None


def screen_stocks(store: Path | None = None, filters: dict | None = None,
                  sort_by: str = "symbol", descending: bool = False,
                  large_min: float | None = None,
                  mid_min: float | None = None) -> dict:
    """Read stored symbols; null metrics never pass a numeric filter."""
    from niveshdristi.markets.context import market_data_index_symbols

    target = store or external_store_dir()
    filters = filters or {}
    rows = []
    index_symbols = set(market_data_index_symbols())
    symbols = [path.name.removesuffix("_meta.json")
               for path in target.glob("*_meta.json")
               if path.name.removesuffix("_meta.json") not in index_symbols]
    for symbol in sorted(symbols):
        stock = read_external_stock(symbol, target)
        if stock is None:
            continue
        bars = stock["history"]["bars"]
        facts = stock["fundamentals"] or {}
        details = stock["details"] or {}
        profile = details.get("profile") or {}
        last = bars[-1] if bars else {}
        previous = bars[-2] if len(bars) > 1 else {}
        close = last.get("close")
        change_pct = ((close / previous["close"] - 1) * 100
                      if close is not None and previous.get("close") else None)
        low, high = facts.get("fiftyTwoWeekLow"), facts.get("fiftyTwoWeekHigh")
        position = ((close - low) / (high - low) * 100
                    if isinstance(close, (int, float))
                    and isinstance(low, (int, float))
                    and isinstance(high, (int, float)) and high > low else None)
        cap = facts.get("marketCap")
        bucket = None
        if isinstance(cap, (int, float)) and large_min is not None and mid_min is not None:
            bucket = "large" if cap >= large_min else "mid" if cap >= mid_min else "small"
        rows.append({"symbol": symbol, "name": profile.get("longName"),
                     "sector": profile.get("sector"), "industry": profile.get("industry"),
                     "price": close, "volume": last.get("volume"),
                     "change_pct": change_pct, "market_cap_bucket": bucket,
                     "trailingPE": facts.get("trailingPE"),
                     "priceToBook": facts.get("priceToBook"),
                     "marketCap": cap, "dividendYield": facts.get("dividendYield"),
                     "returnOnEquity": facts.get("returnOnEquity"),
                     "debtToEquity": facts.get("debtToEquity"),
                     "fifty_two_week_position": position,
                     "sparkline": [bar["close"] for bar in bars[-20:]],
                     "return_1m": _period_return(bars, 30),
                     "return_6m": _period_return(bars, 180),
                     "return_1y": _period_return(bars, 365),
                     "fetched_at": facts.get("fetched_at") or
                     stock["history"]["meta"].get("fetched_at")})
    with_data = len(rows)
    for field, expected in filters.items():
        if field.endswith("_min"):
            key = field.removesuffix("_min")
            rows = [row for row in rows if isinstance(row.get(key), (int, float))
                    and row[key] >= expected]
        elif field.endswith("_max"):
            key = field.removesuffix("_max")
            rows = [row for row in rows if isinstance(row.get(key), (int, float))
                    and row[key] <= expected]
        elif field in ("sector", "market_cap_bucket"):
            rows = [row for row in rows if row.get(field) == expected]
    allowed = {"symbol", "price", "volume", "change_pct", "trailingPE",
               "priceToBook", "marketCap", "dividendYield", "returnOnEquity",
               "debtToEquity", "fifty_two_week_position", "return_1m",
               "return_6m", "return_1y"}
    key = sort_by if sort_by in allowed else "symbol"
    present = [row for row in rows if row.get(key) is not None]
    missing = [row for row in rows if row.get(key) is None]
    present.sort(key=lambda row: row[key], reverse=descending)
    rows = present + missing
    return {"rows": rows, "with_data": with_data, "total": len(symbols),
            "source": "Yahoo Finance via yfinance, unverified, possibly delayed",
            "fetched_at": max((row["fetched_at"] for row in rows
                               if row["fetched_at"]), default=None),
            "bucket_thresholds": {"large_min": large_min, "mid_min": mid_min}}


def external_market_overview(store: Path | None = None) -> dict:
    result = screen_stocks(store)
    rows = result["rows"]
    target = store or external_store_dir()
    def numeric(row, field):
        return row[field] if isinstance(row.get(field), (int, float)) else 0
    movers = [row for row in rows if row["change_pct"] is not None]
    sector_rows: dict[str, list[float]] = {}
    for row in rows:
        if row["sector"] and row["return_1m"] is not None:
            sector_rows.setdefault(row["sector"], []).append(row["return_1m"])
    mood = _stored_market_mood(target, rows)
    return {"top_gainers": sorted(movers, key=lambda row: numeric(row, "change_pct"),
                                  reverse=True)[:5],
            "top_losers": sorted(movers, key=lambda row: numeric(row, "change_pct"))[:5],
            "most_active": sorted(rows, key=lambda row: numeric(row, "volume"),
                                  reverse=True)[:5],
            "fifty_two_week_highs": [row for row in rows
                                     if row["fifty_two_week_position"] is not None
                                     and row["fifty_two_week_position"] >= 95],
            "fifty_two_week_lows": [row for row in rows
                                    if row["fifty_two_week_position"] is not None
                                    and row["fifty_two_week_position"] <= 5],
            "sector_performance": {name: sum(values) / len(values)
                                   for name, values in sector_rows.items()},
            "market_mood": mood,
            "with_data": result["with_data"], "total": result["total"],
            "source": result["source"], "fetched_at": result["fetched_at"]}


def _stored_market_mood(store: Path, rows: list[dict]) -> dict:
    from niveshdristi.markets.context import default_profile

    profile = default_profile()
    index_symbol = profile.volatility_index_symbol
    index = read_external_stock(index_symbol, store) if index_symbol else None
    index_bars = index["history"]["bars"] if index else []
    volatility_score = None
    latest_volatility = None
    if len(index_bars) >= 2:
        observations = [
            row["close"]
            for row in index_bars
            if isinstance(row.get("close"), (int, float))
            and math.isfinite(row["close"])
        ]
        if len(observations) >= 2:
            latest_volatility = observations[-1]
            volatility_score = (
                sum(value <= latest_volatility for value in observations)
                / len(observations)
                * 100
            )

    universe_name = profile.default_universe
    universe_path = store / f"universe_{universe_name}.json"
    try:
        universe_data = json.loads(universe_path.read_text(encoding="utf-8"))
        universe = universe_data.get("symbols", []) if isinstance(universe_data, dict) else []
    except (OSError, ValueError):
        universe = []
    by_symbol = {row["symbol"]: row for row in rows if isinstance(row.get("symbol"), str)}
    changes: list[float] = []
    for symbol in universe:
        row = by_symbol.get(symbol) if isinstance(symbol, str) else None
        value = row.get("change_pct") if row else None
        if isinstance(value, (int, float)) and math.isfinite(value):
            changes.append(float(value))
    advancers = sum(value > 0 for value in changes)
    decliners = sum(value < 0 for value in changes)
    breadth_score = advancers / len(changes) * 100 if changes else None
    value = ((breadth_score + (100 - volatility_score)) / 2
             if breadth_score is not None and volatility_score is not None else None)
    return {
        "value": value,
        "status": "ok" if value is not None else "INSUFFICIENT DATA",
        "label": "indicator, not a prediction",
        "formula": (
            "(advancers ÷ stored members with daily changes × 100 + "
            "100 − stored volatility-index historical percentile) ÷ 2"
        ),
        "source": "stored universe daily closes and stored volatility-index history",
        "index_symbol": index_symbol,
        "volatility_index_close": latest_volatility,
        "volatility_percentile": volatility_score,
        "advancers": advancers if changes else None,
        "decliners": decliners if changes else None,
        "breadth_coverage": len(changes),
        "universe_size": len(universe),
        "fix_command": (
            f'python -m niveshdristi data store-yahoo --universe {universe_name} --out "{store}"; '
            f'python -m niveshdristi data store-yahoo --tickers "{index_symbol}" --out "{store}"'
        ),
    }


def read_external_watchlist(store: Path | None = None) -> list[str]:
    from niveshdristi.markets.context import valid_market_symbol

    path = (store or external_store_dir()) / "watchlist.json"
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
        symbols = value.get("symbols") if isinstance(value, dict) else value
        if not isinstance(symbols, list):
            return []
        return [item for item in symbols if isinstance(item, str)
                and valid_market_symbol(item)]
    except (OSError, ValueError):
        return []
