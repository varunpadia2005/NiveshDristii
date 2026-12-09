"""P20-WEB S1: read-only JSON API for the Next.js frontend.

Standard library only (R4): http.server, GET only, loopback by default.
- CORS: Access-Control-Allow-Origin allows ONLY the localhost:3000
  origins of the web app; every other Origin gets no CORS header.
- Fund ids are validated against the fund base directory (no traversal).
- Responses are JSON built by the existing services view-models — the
  web layer adds no numbers of its own.
- Errors: {"error": ..., "hint": ...} with proper status codes.

Entry point:
    python -m niveshdristi.webapi --fund-base <dir> [--port 8000]
    --host <private-LAN-IPv4> explicitly enables trusted-home-LAN use.
"""

from __future__ import annotations

import argparse
import ipaddress
import json
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse, urlsplit

_ALLOWED_ORIGINS = ("http://localhost:3000", "http://127.0.0.1:3000")
_SAFE_ID = re.compile(r"^[A-Za-z0-9_.-]{1,80}$")


class ApiError(Exception):
    def __init__(self, status: int, error: str, hint: str) -> None:
        self.status = status
        self.error = error
        self.hint = hint


def list_funds(base: str | Path) -> list[str]:
    """Fund ids = directories under the base carrying a ledger.jsonl."""
    root = Path(base)
    if not root.is_dir():
        raise ApiError(400, f"fund base not found: {root}",
                       "pass --fund-base pointing at the demo funds dir")
    out = []
    for child in sorted(root.iterdir()):
        if child.is_dir() and (child / "ledger.jsonl").is_file():
            out.append(child.name)
    return out


def resolve_fund(base: str | Path, fund: str | None) -> Path:
    """Validate the fund id against the base dir (no path traversal)."""
    if not fund or not _SAFE_ID.match(fund):
        raise ApiError(400, f"invalid fund id: {fund!r}",
                       "fund ids are plain directory names")
    if fund in (".", ".."):
        raise ApiError(400, f"invalid fund id: {fund!r}",
                       "fund ids are plain directory names")
    path = Path(base) / fund
    # Containment: the resolved path must stay INSIDE the base dir even
    # if the name slips past the regex (defence in depth for traversal).
    if not path.resolve().is_relative_to(Path(base).resolve()):
        raise ApiError(400, f"fund id escapes the fund base: {fund!r}",
                       "fund ids are plain directory names")
    if not path.is_dir():
        raise ApiError(404, f"unknown fund: {fund!r}",
                       "GET /api/funds lists the available funds")
    return path


_KNOWN_ENDPOINTS = frozenset({
    "funds", "overview", "nav", "watchlist", "signals", "market",
    "holdings", "orders", "paper", "deepdive", "backtest", "settings",
    "names", "names-status", "explore", "explore-limits", "quotes",
    "live/quotes", "external-stock", "screener", "external-market",
    "external-watchlist", "health", "intraday", "portfolio/dashboard",
})


def rate_limit_state_pub() -> dict:
    from niveshdristi.explore.service import rate_limit_state

    return rate_limit_state()


def call_service(name: str, base: str, fund: str | None,
                 symbol: str | None, query: str = "",
                 client_id: str = "server") -> dict:
    """Dispatch to the read-only services view-models. Import inside so
    the module import stays cheap and testable. Unknown endpoints
    (favicon.ico etc.) 404 here BEFORE fund validation, so non-API
    paths never produce a misleading 400."""
    if name not in _KNOWN_ENDPOINTS:
        raise ApiError(404, f"unknown endpoint: {name!r}",
                       "see the endpoint list in web/README.md")
    query_all = parse_qs(urlparse(query).query)
    if name == "portfolio/dashboard":
        from niveshdristi.services.personal_dashboard import build_dashboard

        portfolio_name = (query_all.get("portfolio") or [None])[0]
        shock_raw = (query_all.get("custom_shock_pct") or [None])[0]
        try:
            shock = float(shock_raw) if shock_raw is not None else None
        except ValueError as exc:
            raise ApiError(400, "invalid scenario input", "custom shock must be a number") from exc
        return build_dashboard(portfolio_name, custom_shock_pct=shock)
    if name == "funds":
        return {"funds": list_funds(base)}
    if name == "health":
        from niveshdristi.services.external_store import read_health_status

        return read_health_status(base)
    if name == "intraday":
        from niveshdristi.explore.live import live_quotes

        sym = (query_all.get("symbol") or [""])[0]
        range_name = (query_all.get("range") or [""])[0]
        try:
            return live_quotes.get_intraday(sym, range_name)
        except ValueError as exc:
            raise ApiError(400, str(exc), "pass symbol and range 1D, 1W or 1M") from exc
    if name == "live/quotes":
        from niveshdristi.explore.live import live_quotes

        raw = (query_all.get("symbols") or [""])[0]
        try:
            return live_quotes.get([part for part in raw.split(",") if part])
        except ValueError as exc:
            raise ApiError(400, str(exc), "pass up to 25 valid symbols") from exc
    if name == "external-stock":
        from niveshdristi.markets.context import valid_market_symbol
        from niveshdristi.services.external_store import (
            external_store_dir,
            read_external_stock,
        )

        sym = (query_all.get("symbol") or [""])[0].strip().upper()
        if not valid_market_symbol(sym):
            raise ApiError(400, f"invalid symbol: {sym!r}",
                           "pass a valid market symbol")
        result = read_external_stock(sym)
        if result is None:
            return {"available": False, "code": "no_stored_data", "symbol": sym,
                    "store_name": external_store_dir().name,
                    "history": {"bars": [], "meta": None},
                    "fundamentals": None, "details": None}
        return {**result, "available": True, "symbol": sym,
                "store_name": external_store_dir().name}
    if name == "screener":
        from niveshdristi.services.external_store import screen_stocks

        allowed = {"price", "volume", "trailingPE", "priceToBook", "marketCap",
                   "dividendYield", "returnOnEquity", "debtToEquity",
                   "fifty_two_week_position", "return_1m", "return_6m", "return_1y"}
        filters: dict = {}
        for name_part, values in query_all.items():
            if name_part.endswith(("_min", "_max")):
                field = name_part.rsplit("_", 1)[0]
                if field in allowed:
                    try:
                        filters[name_part] = float(values[0])
                    except ValueError as exc:
                        raise ApiError(400, "invalid numeric filter",
                                       "provide a number") from exc
        for field in ("sector", "market_cap_bucket"):
            if query_all.get(field):
                filters[field] = query_all[field][0]
        try:
            large = float(query_all["large_min"][0]) if "large_min" in query_all else None
            mid = float(query_all["mid_min"][0]) if "mid_min" in query_all else None
        except ValueError as exc:
            raise ApiError(400, "invalid bucket threshold", "provide a number") from exc
        return screen_stocks(filters=filters,
                             sort_by=(query_all.get("sort") or ["symbol"])[0],
                             descending=(query_all.get("desc") or ["0"])[0] == "1",
                             large_min=large, mid_min=mid)
    if name == "external-market":
        from niveshdristi.services.external_store import external_market_overview

        return external_market_overview()
    if name == "external-watchlist":
        from niveshdristi.services.external_store import read_external_watchlist

        return {"symbols": read_external_watchlist()}
    if name == "explore":
        from niveshdristi.explore.service import (
            ExploreError as _EE,
        )
        from niveshdristi.explore.service import (
            fetch_history as _fetch_history,
        )

        sym = (query_all.get("symbol") or [""])[0]
        period = (query_all.get("period") or ["1Y"])[0]
        do_refresh = (query_all.get("refresh") or ["0"])[0] == "1"
        try:
            result = _fetch_history(sym, period, refresh=do_refresh)
        except _EE as exc:
            raise ApiError(exc.status, exc.error, exc.hint) from exc
        return {**result, "limits": rate_limit_state_pub()}
    if name == "explore-limits":
        return rate_limit_state_pub()
    if name == "quotes":
        from niveshdristi.quotes.errors import QuoteError
        from niveshdristi.webapi.quotes import get_quotes

        try:
            return get_quotes(query, client_id=client_id)
        except QuoteError as exc:
            payload = exc.to_payload()
            raise ApiError(
                exc.status_code, str(payload["error"]), str(payload["hint"]),
            ) from None
    if name == "names":
        from niveshdristi.names.resolve import search as names_search

        query_all = parse_qs(urlparse(query).query)
        q = (query_all.get("q") or [""])[0]
        if len(q) > 80:
            raise ApiError(400, "search query too long (max 80 chars)",
                           "search by ticker or company name")
        limit_raw = (query_all.get("limit") or ["20"])[0]
        try:
            limit = int(limit_raw)
        except ValueError as exc:
            raise ApiError(400, f"invalid limit: {limit_raw!r}",
                           "limit must be an integer") from exc
        return {"results": names_search(q, limit=limit)}
    if name == "names-status":
        from niveshdristi.names.refresh import names_dir, status

        st = status(names_dir())
        return {"stored": st.get("stored", False),
                "meta": st.get("meta"),
                "path": st.get("path"),
                "hint": st.get("hint")}
    if name == "settings":
        from niveshdristi.services.paper_detail import settings_view

        return settings_view()
    path = resolve_fund(base, fund)
    assert fund is not None  # resolve_fund guarantees a valid id
    _ = path  # fund id already validated; services re-validate internally
    if name == "overview":
        from niveshdristi.services.fund_overview import fund_overview

        return fund_overview(fund, base=base)
    if name == "nav":
        from niveshdristi.services.fund_overview import nav_series

        return {"series": nav_series(fund, base=base)}
    if name == "watchlist":
        from niveshdristi.names.resolve import resolve
        from niveshdristi.services.market_view import watchlist

        payload = watchlist(fund, base=base)
        for row in payload.get("rows", []):
            info = resolve(row["symbol"])
            row["name"] = info["name"] if info else None
            row["exchange"] = info["exchange"] if info else ""
        return payload
    if name == "signals":
        from niveshdristi.services.market_view import signals_board

        return {"rows": signals_board(fund, base=base)}
    if name == "market":
        from niveshdristi.services.market_view import market_overview

        return market_overview(fund, base=base)
    if name == "holdings":
        from niveshdristi.names.resolve import resolve
        from niveshdristi.services.fund_overview import holdings_view

        payload = holdings_view(fund, base=base)
        for row in payload.get("rows", []):
            info = resolve(row["symbol"])
            row["name"] = info["name"] if info else None
        return payload
    if name == "orders":
        from niveshdristi.services.paper_detail import orders_view

        return orders_view(fund, base=base)
    if name == "paper":
        from niveshdristi.services.fund import read_fund

        return read_fund(fund, base=base)
    if name == "deepdive":
        if not symbol or not _SAFE_ID.match(symbol):
            raise ApiError(400, f"invalid symbol: {symbol!r}",
                           "symbols are plain tickers")
        from niveshdristi.names.resolve import resolve
        from niveshdristi.services.deep_dive import deep_dive

        payload = deep_dive(symbol, fund, base=base)
        info = resolve(symbol)
        payload["resolved_name"] = info["name"] if info else None
        return payload
    if name == "backtest":
        from niveshdristi.services.backtest_lab import (
            content_key,
            run_backtest_service,
        )

        key = content_key(fund, base)
        return run_backtest_service(fund, base, _key=key)
    raise ApiError(404, f"unknown endpoint: {name!r}",
                   "see the endpoint list in web/README.md")


class Handler(BaseHTTPRequestHandler):
    fund_base: str = ""
    loopback_only: bool = True
    _private_dashboard_request: bool = False
    _last_status: int = 0

    def _dashboard_guard(self) -> tuple[int, str] | None:
        if not self.loopback_only:
            return 404, "not found"
        host = self.headers.get("Host", "")
        try:
            hostname = urlsplit(f"//{host}").hostname
        except ValueError:
            hostname = None
        if hostname not in {"127.0.0.1", "localhost"}:
            return 403, "local Host required"
        origin = self.headers.get("Origin", "")
        if origin and origin not in _ALLOWED_ORIGINS:
            return 403, "local Origin required"
        return None

    def do_GET(self) -> None:  # noqa: N802 - http.server API name
        origin = self.headers.get("Origin", "")
        parsed = urlparse(self.path)
        qs = parse_qs(parsed.query)
        fund = qs.get("fund", [None])[0]
        symbol = qs.get("symbol", [None])[0]
        name = parsed.path.removeprefix("/api/").strip("/") or "funds"
        self._private_dashboard_request = name == "portfolio/dashboard"
        if self._private_dashboard_request:
            rejected = self._dashboard_guard()
            if rejected:
                status, message = rejected
                self._respond(status, json.dumps(
                    {"error": message, "hint": "use the local web app"}
                ).encode("utf-8"), origin)
                return
            from niveshdristi.services.local_auth import dashboard_session_allowed

            if not dashboard_session_allowed(self.headers.get("Cookie")):
                self._respond(401, json.dumps(
                    {"error": "local session required", "hint": "unlock the local app"}
                ).encode("utf-8"), origin)
                return
        try:
            payload = call_service(name, self.fund_base, fund, symbol,
                                   query=self.path,
                                   client_id=self.client_address[0])
            body = json.dumps(payload, default=str).encode("utf-8")
            self._respond(200, body, origin)
        except ApiError as exc:
            self._respond(exc.status, json.dumps(
                {"error": exc.error, "hint": exc.hint}).encode("utf-8"),
                origin)
        except Exception as exc:  # noqa: BLE001 - typed JSON error out
            from niveshdristi.quotes.redaction import Redactor

            safe_message = Redactor.from_environment().redact_text(str(exc))
            self._respond(500, json.dumps(
                {"error": f"{type(exc).__name__}: {safe_message}",
                 "hint": "see the server log"}).encode("utf-8"), origin)

    def _respond(self, status: int, body: bytes, origin: str) -> None:
        self._last_status = status
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        if self._private_dashboard_request:
            self.send_header("Cache-Control", "no-store")
        if origin in _ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self) -> None:  # noqa: N802
        self._reject_method()

    def do_PUT(self) -> None:  # noqa: N802
        self._reject_method()

    def do_DELETE(self) -> None:  # noqa: N802
        self._reject_method()

    def _reject_method(self) -> None:
        self._respond(405, json.dumps(
            {"error": "method not allowed — this API is read-only (GET)",
             "hint": "use GET; the web layer never mutates funds"}
        ).encode("utf-8"), self.headers.get("Origin", ""))

    def log_message(self, format: str, *args: object) -> None:  # noqa: A002
        if self._private_dashboard_request:
            print(f"[webapi] {self.address_string()} portfolio/dashboard {self._last_status}")
            return
        print(f"[webapi] {self.address_string()} {format % args}")


def build_server(fund_base: str, port: int,
                 host: str = "127.0.0.1") -> ThreadingHTTPServer:
    """Bind loopback by default; an explicit private IPv4 enables LAN use."""
    try:
        address = ipaddress.ip_address(host)
    except ValueError as exc:
        raise ValueError("--host must be a numeric IPv4 address") from exc
    if not isinstance(address, ipaddress.IPv4Address) or not (
        address.is_loopback or (address.is_private and not address.is_link_local
                                and not address.is_unspecified and not address.is_reserved)
    ):
        raise ValueError("--host must be loopback or a private LAN IPv4 address")
    handler = type("BoundHandler", (Handler,), {"fund_base": fund_base})
    server = ThreadingHTTPServer((host, port), handler)
    handler.loopback_only = server.server_address[0] == "127.0.0.1"
    return server


def main() -> None:
    parser = argparse.ArgumentParser(
        description="NiveshDristi read-only JSON API (loopback by default)")
    parser.add_argument("--fund-base", required=True)
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--host", default="127.0.0.1",
                        help="127.0.0.1 by default; private IPv4 for explicit LAN use")
    args = parser.parse_args()
    if args.port < 0:
        raise SystemExit("--port must be >= 0")
    server = build_server(args.fund_base, args.port, args.host)
    host, bound_port = server.server_address[:2]
    if host != "127.0.0.1":
        print("[webapi] LAN mode: no login; use only on a trusted home network")
    from niveshdristi.explore.live import live_quotes

    live_quotes.start()
    print(f"[webapi] serving GET-only JSON API on http://{host}:{bound_port} "
          f"(fund base: {args.fund_base})")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("[webapi] stopping")


if __name__ == "__main__":
    main()
