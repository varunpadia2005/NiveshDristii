"""Requested-symbol Yahoo quote refresh for display only.

No fund or trading module imports this module. Network access occurs only in
the worker started by the HTTP server, never at import time.
"""

from __future__ import annotations

import json
import math
import os
import random
import tempfile
import threading
import time
from collections.abc import Callable
from datetime import datetime
from numbers import Real
from pathlib import Path
from typing import Any

from niveshdristi.explore.service import explore_dir
from niveshdristi.markets.context import (
    default_profile,
    market_holidays,
    market_index_symbols,
    market_state,
    profile_timezone,
    provider_symbol,
    strip_exchange_suffix,
)

SOURCE = "Yahoo Finance via yfinance, unverified, possibly delayed"
INDICES = set(market_index_symbols())
_DEFAULT_STORE = object()
_RATE_LIMIT_BASE_S = 60
_RATE_LIMIT_CAP_S = 15 * 60
def _safe_symbols(symbols: list[str], cap: int) -> list[str]:
    from niveshdristi.explore.service import ExploreError, validate_symbol

    if len(symbols) > cap:
        raise ValueError(f"at most {cap} symbols per request")
    result = []
    for symbol in symbols:
        value = symbol.strip().upper()
        if value not in INDICES:
            try:
                base = strip_exchange_suffix(value)
                validate_symbol(base)
            except ExploreError as exc:
                raise ValueError(exc.error) from exc
            if value != base:
                value = provider_symbol(value)
            else:
                value = base
        if value not in result:
            result.append(value)
    return result


def _number(value: Any) -> float | None:
    if isinstance(value, Real) and not isinstance(value, bool):
        number = float(value)
        return number if math.isfinite(number) else None
    return None


INTRADAY_RANGES = {
    "1D": ("1m", "1d"), "1W": ("5m", "5d"),
    "1M": ("30m", "1mo"),
}


def intraday_limit(interval: str, period: str) -> tuple[str, str]:
    limits = {"1m": {"1d", "5d"}, "2m": {"5d", "1mo"},
              "5m": {"5d", "1mo", "3mo"}, "15m": {"5d", "1mo", "3mo"},
              "30m": {"5d", "1mo", "3mo"}, "60m": {"5d", "1mo", "3mo", "6mo", "1y"},
              "90m": {"5d", "1mo", "3mo"}, "1h": {"5d", "1mo", "3mo", "6mo", "1y"}}
    if period not in limits.get(interval, set()):
        raise ValueError(f"yfinance interval {interval} does not support requested period {period}")
    return interval, period


def _to_intraday_rows(frame: Any) -> list[dict]:
    rows = []
    for stamp, row in frame.iterrows():
        timestamp = stamp.isoformat() if hasattr(stamp, "isoformat") else str(stamp)
        try:
            parsed = datetime.fromisoformat(timestamp)
            if parsed.tzinfo is None:
                parsed = parsed.replace(tzinfo=profile_timezone())
            local = parsed.astimezone(profile_timezone())
            session = default_profile().session
            if session.open is not None and local.time() < session.open:
                continue
            if session.close is not None and local.time() >= session.close:
                continue
        except ValueError:
            continue
        values = {name: _number(row.get(column)) for name, column in
                  (("open", "Open"), ("high", "High"), ("low", "Low"), ("close", "Close"),
                   ("volume", "Volume"))}
        if values["close"] is not None:
            rows.append({"timestamp": local.isoformat(), **values})
    return rows


class LiveQuoteRefresher:
    def __init__(self, fetcher: Callable[[str], Any] | None = None,
                 now: Callable[[], datetime] | None = None,
                 monotonic: Callable[[], float] = time.monotonic,
                 sleep: Callable[[float], None] = time.sleep,
                 cap: int = 25, batch_size: int = 5,
                 snapshot_store: Path | None | object = None) -> None:
        self._fetcher = fetcher
        self._now = now or (lambda: datetime.now(profile_timezone()))
        self._monotonic = monotonic
        self._sleep = sleep
        self.cap = cap
        self.batch_size = batch_size
        self._dynamic_snapshot_store = snapshot_store is _DEFAULT_STORE
        self._snapshot_store = (snapshot_store if isinstance(snapshot_store, Path)
                                else None)
        self._cache: dict[str, tuple[float, dict]] = {}
        self._pending: set[str] = set()
        self._recent: dict[str, float] = {}
        self._retry_after = 0.0
        self._rate_limit_count = 0
        self.last_error: str | None = None
        self._lock = threading.Lock()
        self._worker: threading.Thread | None = None

    @property
    def snapshot_store(self) -> Path | None:
        if self._dynamic_snapshot_store:
            return explore_dir()
        return self._snapshot_store

    def start(self) -> None:
        if self._worker is None:
            self._worker = threading.Thread(target=self._run, daemon=True,
                                            name="ndr-live-quotes")
            self._worker.start()

    def _poll_delay_s(self) -> float:
        ttl = 5 if market_state(self._now()) != "Market closed" else 60
        with self._lock:
            retry = max(0.0, self._retry_after - self._monotonic())
        return max(ttl, retry)

    def get(self, symbols: list[str]) -> dict:
        selected = _safe_symbols(symbols, self.cap)
        now = self._monotonic()
        state = market_state(self._now())
        ttl = 5 if state != "Market closed" else 60
        rows = []
        with self._lock:
            for symbol in selected:
                self._recent[symbol] = now
                saved = self._cache.get(symbol)
                if saved is None or now - saved[0] >= ttl:
                    self._pending.add(symbol)
                rows.append(saved[1] if saved else {
                    "symbol": symbol, "status": "pending", "updated_at": None,
                    "freshness_label": "DELAYED / UNVERIFIED", "source": SOURCE,
                })
            retry = max(0.0, self._retry_after - now)
        return {"quotes": rows, "market_state": state,
                "market_open": state != "Market closed",
                "source": SOURCE, "refresh_after_s": max(ttl, retry),
                "updated_at": self._now().isoformat(),
                "freshness_label": "DELAYED / UNVERIFIED",
                "holiday_note": ("Official holiday calendar unavailable for this year"
                                 if self._now().year not in market_holidays()[1] else None)}

    def _run(self) -> None:
        while True:
            try:
                self.refresh_once()
            except Exception as exc:
                from niveshdristi.quotes.redaction import Redactor

                self.last_error = Redactor.from_environment().redact_text(str(exc))
            self._sleep(self._poll_delay_s())

    def refresh_once(self) -> None:
        with self._lock:
            if self._monotonic() < self._retry_after:
                return
            selected = sorted(self._pending)[:self.cap]
            self._pending.difference_update(selected)
        if not selected:
            return
        completed: list[dict] = []
        for offset in range(0, len(selected), self.batch_size):
            if offset:
                self._sleep(1)
            for symbol in selected[offset:offset + self.batch_size]:
                row = self._fetch_with_retries(symbol)
                completed.append(row)
                with self._lock:
                    self._cache[symbol] = (self._monotonic(), row)
        if completed and all(row.get("status") == "ok" for row in completed):
            with self._lock:
                self._rate_limit_count = 0
                self._retry_after = 0.0
        store = self.snapshot_store
        if store is not None:
            self.write_snapshot(store)

    def write_snapshot(self, store: Path) -> Path:
        """Atomically publish only recently requested symbols for Streamlit."""
        now = self._monotonic()
        with self._lock:
            self._recent = {symbol: seen for symbol, seen in self._recent.items()
                            if now - seen <= 600}
            symbols = sorted(self._recent,
                             key=lambda symbol: self._recent[symbol],
                             reverse=True)[:self.cap]
            rows = [self._cache[symbol][1] for symbol in symbols if symbol in self._cache]
        stamp = self._now()
        payload = {"quotes": rows, "market_state": market_state(stamp),
                   "updated_at": stamp.isoformat(), "updated_epoch": stamp.timestamp(),
                   "freshness_label": "DELAYED / UNVERIFIED", "source": SOURCE}
        store.mkdir(parents=True, exist_ok=True)
        path = store / "live_quotes.json"
        temporary = None
        try:
            with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=store,
                                             prefix="live_quotes.", suffix=".tmp",
                                             delete=False) as handle:
                temporary = Path(handle.name)
                json.dump(payload, handle)
                handle.write("\n")
            os.replace(temporary, path)
        finally:
            if temporary is not None:
                temporary.unlink(missing_ok=True)
        return path

    def _fetch_with_retries(self, symbol: str) -> dict:
        for attempt in range(3):
            try:
                row = self._fetch(symbol)
            except Exception as exc:
                from niveshdristi.quotes.redaction import Redactor

                safe_error = Redactor.from_environment().redact_text(str(exc))
                self.last_error = f"{symbol}: {safe_error}"
                rate_limited = any(part in str(exc).lower()
                                   for part in ("429", "rate limit", "too many requests"))
                if rate_limited:
                    with self._lock:
                        self._rate_limit_count += 1
                        base = min(
                            _RATE_LIMIT_CAP_S,
                            _RATE_LIMIT_BASE_S * 2 ** (self._rate_limit_count - 1),
                        )
                        backoff = (base if self._rate_limit_count == 1 else
                                   min(_RATE_LIMIT_CAP_S, max(
                                       _RATE_LIMIT_BASE_S,
                                       round(base * random.uniform(0.9, 1.1)),
                                   )))
                        self._retry_after = self._monotonic() + backoff
                    self._write_error_heartbeat(backoff)
                    return {"symbol": symbol, "status": "rate_limited",
                            "error": f"{symbol}: rate limited; retrying in {backoff} s",
                            "retry_after_s": backoff, "source": SOURCE,
                            "updated_at": self._now().isoformat(),
                            "freshness_label": "DELAYED / UNVERIFIED"}
                if attempt < 2:
                    self._sleep(2 ** attempt)
                else:
                    self._write_error_heartbeat(0)
                    return {
                        "symbol": symbol,
                        "status": "error",
                        "error": f"{symbol}: {safe_error}",
                        "source": SOURCE,
                        "updated_at": self._now().isoformat(),
                        "freshness_label": "DELAYED / UNVERIFIED",
                    }
            else:
                self.last_error = None
                return row
        raise AssertionError("retry loop exhausted")

    def _write_error_heartbeat(self, retry_after_s: int) -> None:
        store = self.snapshot_store
        if store is not None:
            write_heartbeat(store, self, 0, retry_after_s)

    def get_intraday(self, symbol: str, range_name: str) -> dict:
        safe = _safe_symbols([symbol], 1)[0]
        if range_name not in INTRADAY_RANGES:
            raise ValueError("range must be 1D, 1W or 1M for intraday bars")
        interval, period = intraday_limit(*INTRADAY_RANGES[range_name])
        store = self.snapshot_store or explore_dir()
        path = store / f"{safe}_{interval}.json"
        now = self._now()
        ttl = 5 if range_name == "1D" and market_state(now) != "Market closed" else 300
        try:
            cached = json.loads(path.read_text(encoding="utf-8"))
            age = max(0, now.timestamp() - float(cached["fetched_epoch"]))
            if age < ttl and isinstance(cached.get("bars"), list):
                return {**cached, "age_s": round(age), "cache_hit": True}
        except (OSError, ValueError, TypeError, KeyError):
            pass
        try:
            ticker_name = provider_symbol(safe)
            ticker = self._fetcher(ticker_name) if self._fetcher else None
            if ticker is None:
                import yfinance as yf

                ticker = yf.Ticker(ticker_name)
            frame = ticker.history(period=period, interval=interval)
            if frame is None or frame.empty:
                return {"symbol": safe, "range": range_name, "interval": interval,
                        "bars": [], "source": SOURCE,
                        "error": f"Yahoo returned no data for {safe} ({range_name})",
                        "market_state": market_state(now), "cache_hit": False}
            bars = _to_intraday_rows(frame)
            if not bars:
                return {"symbol": safe, "range": range_name, "interval": interval,
                        "bars": [], "source": SOURCE,
                        "error": (f"Yahoo returned no regular-session bars for "
                                  f"{safe} ({range_name})"),
                        "market_state": market_state(now), "cache_hit": False}
        except Exception as exc:
            from niveshdristi.quotes.redaction import Redactor

            return {"symbol": safe, "range": range_name, "interval": interval,
                    "bars": [], "source": SOURCE, "error":
                    Redactor.from_environment().redact_text(str(exc)),
                    "market_state": market_state(now), "cache_hit": False}
        payload = {"symbol": safe, "range": range_name, "interval": interval,
                   "bars": bars, "source": SOURCE, "fetched_at": now.isoformat(),
                   "fetched_epoch": now.timestamp(), "market_state": market_state(now),
                   "closed_last_session": market_state(now) == "Market closed",
                   "measured_delay_s": max(0, round(now.timestamp() - datetime.fromisoformat(
                       bars[-1]["timestamp"]).timestamp()))}
        store.mkdir(parents=True, exist_ok=True)
        temporary = None
        try:
            with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=store,
                                             prefix=f"{safe}_{interval}.", suffix=".tmp",
                                             delete=False) as handle:
                temporary = Path(handle.name)
                json.dump(payload, handle)
                handle.write("\n")
            os.replace(temporary, path)
        finally:
            if temporary is not None:
                temporary.unlink(missing_ok=True)
        return {**payload, "age_s": 0, "cache_hit": False}

    def _fetch(self, symbol: str) -> dict:
        if self._fetcher is None:
            import yfinance as yf

            ticker = yf.Ticker(provider_symbol(symbol))
        else:
            ticker = self._fetcher(provider_symbol(symbol))
        now = self._now()
        open_hours = market_state(now) != "Market closed"
        frame = ticker.history(period="1d" if open_hours else "5d",
                               interval="1m" if open_hours else "1d")
        if frame is None or frame.empty:
            raise ValueError(f"Yahoo returned no data for {symbol}")
        latest = frame.iloc[-1]
        info = ticker.fast_info
        last = _number(latest.get("Close"))
        previous = _number(info.get("previous_close"))
        change = last - previous if last is not None and previous else None
        low = _number(latest.get("Low"))
        high = _number(latest.get("High"))
        year_low = _number(info.get("year_low"))
        year_high = _number(info.get("year_high"))
        bar_time = frame.index[-1]
        exchange_timestamp = bar_time.isoformat() if hasattr(bar_time, "isoformat") else None
        stale_after = 90 if open_hours else 75 * 60
        stale = False
        if exchange_timestamp:
            try:
                parsed = datetime.fromisoformat(exchange_timestamp)
                if parsed.tzinfo is None:
                    parsed = parsed.replace(tzinfo=profile_timezone())
                stale = (now - parsed.astimezone(profile_timezone())).total_seconds() > stale_after
            except ValueError:
                stale = True
        return {"symbol": symbol, "status": "ok", "last": last,
                "change": change,
                "change_pct": change / previous * 100 if change is not None and previous else None,
                "open": _number(latest.get("Open")),
                "high": high,
                "low": low,
                "day_range": {"low": low, "high": high},
                "prev_close": previous,
                "volume": _number(latest.get("Volume")),
                "fifty_two_week_high": year_high,
                "fifty_two_week_low": year_low,
                "fifty_two_week_range": {"low": year_low, "high": year_high},
                "updated_at": self._now().isoformat(),
                "exchange_timestamp": exchange_timestamp,
                "stale": stale, "source": SOURCE,
                "freshness_label": "DELAYED / UNVERIFIED"}


def live_refresh_loop(refresher: LiveQuoteRefresher, symbols: list[str],
                      sleep: Callable[[float], None] = time.sleep) -> None:
    """Foreground refresh until Ctrl+C; each cycle requests at most cap symbols."""
    offset = 0
    try:
        while True:
            batch = symbols[offset:offset + refresher.cap]
            if not batch:
                offset = 0
                batch = symbols[:refresher.cap]
            response = refresher.get(batch)
            refresher.refresh_once()
            if refresher.snapshot_store is not None:
                write_heartbeat(refresher.snapshot_store, refresher, len(symbols))
            offset += len(batch)
            if offset >= len(symbols):
                offset = 0
            sleep(response["refresh_after_s"])
    except KeyboardInterrupt:
        return


def write_heartbeat(store: Path, refresher: LiveQuoteRefresher,
                    symbol_count: int, retry_after_s: int | None = None) -> Path:
    """Publish a PID and last error without logging credentials or holdings."""
    now = refresher._now()
    payload = {"pid": os.getpid(), "updated_at": now.isoformat(),
               "updated_epoch": now.timestamp(), "market_state": market_state(now),
               "symbol_count": symbol_count, "last_error": refresher.last_error,
               "next_retry_s": (retry_after_s if retry_after_s is not None else
                                max(0, round(refresher._retry_after - refresher._monotonic())))}
    store.mkdir(parents=True, exist_ok=True)
    path = store / "feed_heartbeat.json"
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=store,
                                         prefix="feed_heartbeat.", suffix=".tmp",
                                         delete=False) as handle:
            temporary = Path(handle.name)
            json.dump(payload, handle)
            handle.write("\n")
        os.replace(temporary, path)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)
    return path


live_quotes = LiveQuoteRefresher(snapshot_store=_DEFAULT_STORE)
