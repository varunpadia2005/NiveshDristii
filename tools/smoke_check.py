"""Read-only local HTTP checks for the API, Next.js routes and Streamlit."""
from __future__ import annotations

import json
import time
from urllib.error import URLError
from urllib.request import urlopen

API = "http://127.0.0.1:8000"
WEB = "http://127.0.0.1:3000"
STREAMLIT = "http://127.0.0.1:8501"
API_ROUTES = (
    "/api/health", "/api/funds", "/api/overview", "/api/nav",
    "/api/watchlist", "/api/signals", "/api/market", "/api/holdings",
    "/api/orders", "/api/paper", "/api/deepdive", "/api/backtest",
    "/api/settings", "/api/names", "/api/names-status", "/api/explore",
    "/api/explore-limits", "/api/quotes", "/api/live/quotes?symbols=%5ENSEI",
    "/api/external-stock?symbol=RELIANCE", "/api/screener",
    "/api/external-market", "/api/external-watchlist",
)
WEB_ROUTES = ("/", "/explorer", "/screener", "/watchlist", "/holdings",
              "/orders", "/trades", "/pnl", "/market", "/signals",
              "/backtest", "/paper", "/settings")


def check(url: str) -> tuple[int, float, int, str]:
    start = time.monotonic()
    try:
        with urlopen(url, timeout=5) as response:
            body = response.read()
            status = response.status
        reason = ""
        if "/api/" in url:
            try:
                value = json.loads(body)
                reason = "error field" if isinstance(value, dict) and "error" in value else (
                    "empty" if value in ({}, [], None, "") else "payload"
                )
            except (ValueError, UnicodeDecodeError):
                reason = "non-JSON"
        else:
            reason = "empty" if not body else "body"
        return status, time.monotonic() - start, len(body), reason
    except (OSError, URLError, TimeoutError) as exc:
        return 0, time.monotonic() - start, 0, f"ERROR {type(exc).__name__}: {exc}"


def main() -> int:
    rows = [(API + route, check(API + route)) for route in API_ROUTES]
    rows.extend((WEB + route, check(WEB + route)) for route in WEB_ROUTES)
    rows.append((STREAMLIT + "/_stcore/health", check(STREAMLIT + "/_stcore/health")))
    print(f"{'URL':64} {'HTTP':>4} {'seconds':>8} {'bytes':>8} result")
    failed = False
    for url, (status, seconds, size, reason) in rows:
        print(f"{url:64.64} {status:>4} {seconds:8.3f} {size:8} {reason}")
        failed |= status < 200 or status >= 400 or reason.startswith("ERROR")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
