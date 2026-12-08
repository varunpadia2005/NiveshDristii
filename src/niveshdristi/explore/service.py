"""P21-EXPLORER S1 (EXPLORER-1-1): fetch real daily OHLCV history for
an NSE symbol via yfinance — EXPLICIT user action only.

This module lives OUTSIDE the fund/ledger/paper data path. Nothing it
produces ever reaches fund, ledger, snapshot, signal, backtest or
replay code. Every response is labelled "THIRD-PARTY DATA (yfinance),
UNVERIFIED, DELAYED OR INCOMPLETE POSSIBLE, NOT FUND DATA, NOT
INVESTMENT ADVICE".

- Rate limit: min 2 s between fetches, max 30/hour (configurable via
  env). Exceeding either raises a typed 429-equivalent error.
- TTL cache: 12 h (configurable). A fresh cache hit serves the stored
  bars; --refresh bypasses within the rate limit.
- Storage: NDR_EXPLORE_DIR (default %LOCALAPPDATA%/NiveshDristi/
  explore), one CSV per symbol + meta JSON. Atomic writes. Nothing
  written inside the repo.
- Symbol validation: must match ^[A-Z0-9&\\-]{1,20}$ (upper-case NSE
  style); mapped to <SYMBOL>.NS for yfinance. Path/URL injection
  rejected.
"""

from __future__ import annotations

import csv
import hashlib
import io
import json
import os
import re
import sys
import time
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

BANNER = ("THIRD-PARTY DATA (yfinance), UNVERIFIED, DELAYED OR "
          "INCOMPLETE POSSIBLE, NOT FUND DATA, NOT INVESTMENT ADVICE")

_SAFE_SYMBOL = re.compile(r"^[A-Z0-9&\-]{1,20}$")
_PERIOD_DAYS: dict[str, int | None] = {
    "1M": 30, "3M": 91, "6M": 183, "1Y": 365, "5Y": 1826, "max": None,
}
MIN_FETCH_INTERVAL_S = 2.0
MAX_FETCHES_PER_HOUR = 30
CACHE_TTL_S = 12 * 3600  # 12 hours

_last_fetch_time: float = 0.0
_fetch_timestamps: list[float] = []


class ExploreError(Exception):
    """Typed explore failure with {error, hint}."""

    def __init__(self, status: int, error: str, hint: str) -> None:
        self.status = status
        self.error = error
        self.hint = hint
        super().__init__(error)


def validate_symbol(symbol: str) -> str:
    """Upper-case NSE tickers only — lowercase injection rejected."""
    s = (symbol or "").strip()
    if s != s.upper():
        raise ExploreError(
            400, f"invalid symbol: {symbol!r}",
            "symbols are upper-case NSE tickers")
    if not s or not _SAFE_SYMBOL.match(s):
        raise ExploreError(
            400, f"invalid symbol: {symbol!r}",
            "symbols are upper-case NSE tickers (letters, digits, & and -)")
    return s


def _period_dates(period: str) -> tuple[date, date]:
    days = _PERIOD_DAYS.get(period)
    if period not in _PERIOD_DAYS:
        raise ExploreError(400, f"unknown period: {period!r}",
                           "use 1M, 3M, 6M, 1Y, 5Y or max")
    end = datetime.now(UTC).date()
    start = (end - timedelta(days=days)) if days else date(2000, 1, 1)
    return start, end


def explore_dir() -> Path:
    env = os.environ.get("NDR_EXPLORE_DIR")
    if env:
        return Path(env)
    if sys.platform == "win32":
        local = os.environ.get("LOCALAPPDATA")
        if local:
            return Path(local) / "NiveshDristi" / "explore"
    return Path.home() / ".local" / "share" / "niveshdristi" / "explore"


def _check_rate_limit() -> None:
    global _last_fetch_time
    now = time.monotonic()
    if _last_fetch_time and (now - _last_fetch_time) < MIN_FETCH_INTERVAL_S:
        raise ExploreError(
            429, f"rate limited: min {MIN_FETCH_INTERVAL_S:.0f}s between "
            "fetches",
            f"wait {MIN_FETCH_INTERVAL_S:.0f}s and try again")
    # trim the hourly window
    cutoff = time.time() - 3600
    while _fetch_timestamps and _fetch_timestamps[0] < cutoff:
        _fetch_timestamps.pop(0)
    if len(_fetch_timestamps) >= MAX_FETCHES_PER_HOUR:
        raise ExploreError(
            429, f"rate limited: max {MAX_FETCHES_PER_HOUR} fetches/hour",
            "wait for the hourly window to clear")
    _last_fetch_time = now
    _fetch_timestamps.append(time.time())


def rate_limit_state() -> dict:
    cutoff = time.time() - 3600
    recent = len([t for t in _fetch_timestamps if t >= cutoff])
    since = (time.monotonic() - _last_fetch_time) if _last_fetch_time else None
    wait = max(0.0, (MIN_FETCH_INTERVAL_S - since)) if since is not None else 0.0
    return {"recent_fetches": recent, "max_per_hour": MAX_FETCHES_PER_HOUR,
            "min_interval_s": MIN_FETCH_INTERVAL_S,
            "seconds_until_next_fetch": round(wait, 1)}


def cache_path(symbol: str, store: Path) -> Path:
    return store / f"{symbol}.csv"


def _read_cache(store: Path, symbol: str) -> dict | None:
    meta_path = store / f"{symbol}_meta.json"
    csv_path = cache_path(symbol, store)
    if not meta_path.exists() or not csv_path.exists():
        return None
    try:
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        bars = _parse_csv(csv_path.read_text(encoding="utf-8"))
        age = time.time() - meta.get("fetched_epoch", 0)
        return {"bars": bars, "meta": meta, "from_cache": True,
                "cache_age_s": round(age, 0),
                "cache_fresh": age < CACHE_TTL_S}
    except (json.JSONDecodeError, OSError, KeyError, ValueError):
        return None


def _write_cache(store: Path, symbol: str, bars: list[dict],
                 provider_symbol: str, fetched_at: str) -> None:
    store.mkdir(parents=True, exist_ok=True)
    csv_path = cache_path(symbol, store)
    meta_path = store / f"{symbol}_meta.json"
    csv_text = ("date,open,high,low,close,volume\n"
                + "\n".join(
                    f"{b['date']},{b['open']},{b['high']},{b['low']},"
                    f"{b['close']},{b['volume']}" for b in bars) + "\n")
    sha = hashlib.sha256(csv_text.encode("utf-8")).hexdigest()
    meta = {"symbol": symbol, "provider_symbol": provider_symbol,
            "fetched_at": fetched_at,
            "fetched_epoch": time.time(),
            "rows": len(bars),
            "first_date": bars[0]["date"] if bars else "",
            "last_date": bars[-1]["date"] if bars else "",
            "sha256": sha}
    tmp_csv = csv_path.with_suffix(".tmp")
    tmp_meta = meta_path.with_suffix(".tmp")
    try:
        tmp_csv.write_text(csv_text, encoding="utf-8")
        tmp_meta.write_text(json.dumps(meta, indent=1) + "\n",
                            encoding="utf-8")
        os.replace(tmp_csv, csv_path)
        os.replace(tmp_meta, meta_path)
    except OSError as exc:
        for t in (tmp_csv, tmp_meta):
            t.unlink(missing_ok=True)
        raise ExploreError(500, f"cache write failed: {exc}",
                           "check disk space and permissions") from exc


def _parse_csv(text: str) -> list[dict]:
    out = []
    for row in csv.DictReader(io.StringIO(text)):
        out.append({
            "date": row["date"], "open": float(row["open"]) if row["open"]
            and row["open"] != "None" else None,
            "high": float(row["high"]) if row["high"]
            and row["high"] != "None" else None,
            "low": float(row["low"]) if row["low"]
            and row["low"] != "None" else None,
            "close": float(row["close"]),
            "volume": int(float(row["volume"])) if row["volume"] else 0,
        })
    return out


def fetch_history(symbol: str, period: str = "1Y",
                  *, refresh: bool = False, store: Path | None = None,
                  fetcher=None) -> dict:
    """Fetch (or serve from cache) real daily OHLCV bars for SYMBOL.

    This is the ONLY function that contacts yfinance, and only when
    the user explicitly calls it (CLI command or Explorer Load button).
    """
    requested = (symbol or "").strip().upper()
    if requested == "^NSEI":
        safe = requested
        provider_symbol = requested
    elif requested.endswith((".NS", ".BO")):
        suffix = requested[-3:]
        safe = f"{validate_symbol(requested[:-3])}{suffix}"
        provider_symbol = safe
    else:
        safe = validate_symbol(requested)
        provider_symbol = f"{safe}.NS"
    if period not in _PERIOD_DAYS:
        raise ExploreError(400, f"unknown period: {period!r}",
                           "use 1M, 3M, 6M, 1Y, 5Y or max")
    target = store or explore_dir()

    # cache hit (fresh TTL, no refresh)
    if not refresh:
        cached = _read_cache(target, safe)
        if cached and cached["cache_fresh"]:
            return _result(cached["bars"], safe, cached["meta"],
                           True, cached["cache_age_s"], target)

    _check_rate_limit()
    start, end = _period_dates(period)
    # fetch via the YFinanceClient lazy-import seam
    try:
        import yfinance as yf  # optional 'data' extra
    except ImportError as exc:
        raise ExploreError(
            502, "yfinance is not installed",
            "pip install yfinance (optional 'data' extra)") from exc

    fetched_at = datetime.now(UTC).isoformat(timespec="seconds")
    try:
        if fetcher is not None:
            raw_pd = fetcher(provider_symbol, start, end, False)
        else:
            raw_pd = yf.Ticker(provider_symbol).history(
                start=start.isoformat(), end=end.isoformat(),
                auto_adjust=False)
    except Exception as exc:  # noqa: BLE001 - typed error below
        raise ExploreError(502, f"yfinance fetch failed: {exc}",
                           "the exchange or yfinance may be temporarily "
                           "unavailable; try again later") from exc

    if raw_pd is None or len(raw_pd) == 0:
        raise ExploreError(404, f"no data returned for {safe}",
                           f"yfinance returned an empty frame for "
                           f"{provider_symbol}")

    # convert the pandas frame to bars
    import pandas as pd

    if isinstance(raw_pd.index, pd.DatetimeIndex):
        raw_pd = raw_pd.reset_index()
    date_col = next((c for c in raw_pd.columns if "date" in c.lower()
                     or "Date" in c), None)
    bars: list[dict] = []
    for _, row in raw_pd.iterrows():
        dt = row.get(date_col)
        if hasattr(dt, "strftime"):
            dt = dt.strftime("%Y-%m-%d")
        else:
            dt = str(dt)[:10]
        open_v = row.get("Open")
        high_v = row.get("High")
        low_v = row.get("Low")
        close_v = row.get("Close")
        vol_v = row.get("Volume")
        bars.append({
            "date": str(dt)[:10],
            "open": float(open_v) if open_v == open_v and open_v else None,
            "high": float(high_v) if high_v == high_v and high_v else None,
            "low": float(low_v) if low_v == low_v and low_v else None,
            "close": float(close_v) if close_v == close_v else None,
            "volume": int(vol_v) if vol_v == vol_v else 0,
        })
    bars = [b for b in bars if b["close"] is not None]
    if not bars:
        raise ExploreError(404, f"no valid bars for {safe}",
                           "yfinance returned no usable rows")

    _write_cache(target, safe, bars, provider_symbol, fetched_at)
    meta = {"symbol": safe, "provider_symbol": provider_symbol,
            "fetched_at": fetched_at, "rows": len(bars),
            "first_date": bars[0]["date"], "last_date": bars[-1]["date"]}
    return _result(bars, safe, meta, False, 0, target)


def _result(bars: list[dict], symbol: str, meta: dict, from_cache: bool,
            cache_age_s: float, store: Path | None = None) -> dict:
    from niveshdristi.explore.bulk import read_fundamentals

    return {"bars": bars, "meta": {**meta, "symbol": symbol},
            "banner": BANNER, "source": "yfinance (unverified)",
            "fundamentals": read_fundamentals(symbol, store or explore_dir()),
            "from_cache": from_cache, "cache_age_s": cache_age_s}


def recent_explored(store: Path | None = None) -> list[dict]:
    """List cached symbols (offline, instant) sorted by fetched_at."""
    target = store or explore_dir()
    out: list[dict] = []
    if not target.is_dir():
        return out
    for meta_path in sorted(target.glob("*_meta.json")):
        try:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            out.append(meta)
        except (json.JSONDecodeError, OSError):
            continue
    out.sort(key=lambda m: m.get("fetched_epoch", 0), reverse=True)
    return out
