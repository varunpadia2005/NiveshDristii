"""Local-only, display-only import for a user's own portfolio files."""

from __future__ import annotations

import csv
import json
import os
import re
import sys
import tempfile
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

ALIASES = {
    "symbol": ("symbol", "ticker", "tradingsymbol", "stock", "scrip", "instrument"),
    "quantity": ("quantity", "qty", "shares", "netqty", "holdingquantity"),
    "avg_cost": ("averageprice", "avgprice", "averagecost", "buyprice", "costprice"),
    "exchange": ("exchange", "exch", "segment"),
    "portfolio": ("portfolio", "portfolio_name", "account", "demat"),
    "purchase_date": ("purchasedate", "buydate", "acquired", "date"),
}
_HEADER = re.compile(r"[^a-z0-9]+")


def user_data_dir() -> Path:
    """Private local data root; never inside the checkout by default."""
    configured = os.environ.get("NDR_USER_DATA_DIR")
    if configured:
        return Path(configured).expanduser()
    if sys.platform == "win32" and os.environ.get("LOCALAPPDATA"):
        return Path(os.environ["LOCALAPPDATA"]) / "NiveshDristi" / "user"
    return Path.home() / ".local" / "share" / "niveshdristi" / "user"


def external_store_symbol(symbol: str) -> str:
    from niveshdristi.markets.context import strip_exchange_suffix

    return strip_exchange_suffix(symbol)


def list_portfolios(target: Path | None = None) -> list[dict[str, Any]]:
    root = target or user_data_dir()
    rows = []
    for path in sorted(root.glob("portfolio_*.json")) if root.exists() else []:
        try:
            value = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if isinstance(value, dict) and isinstance(value.get("holdings"), list):
            rows.append(value)
    return rows


def _normalized(value: str) -> str:
    return _HEADER.sub("", value.strip().lower())


def _mapping(headers: list[str], custom: dict[str, str] | None = None) -> dict[str, str]:
    normalized = {_normalized(header): header for header in headers}
    result: dict[str, str] = {}
    for field, aliases in ALIASES.items():
        if custom and field in custom:
            source = custom[field]
            if source not in headers:
                raise ValueError(f"mapped header {source!r} not found")
            result[field] = source
            continue
        for alias in aliases:
            if _normalized(alias) in normalized:
                result[field] = normalized[_normalized(alias)]
                break
    return result


def parse_holdings(path: Path, custom: dict[str, str] | None = None) -> dict[str, Any]:
    """Parse CSV without echoing any row contents to the caller or logs."""
    with path.open(encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        headers = list(reader.fieldnames or [])
        mapping = _mapping(headers, custom)
        if "symbol" not in mapping or "quantity" not in mapping:
            raise ValueError(
                f"unrecognized headers {headers!r}; map symbol and quantity with --map"
            )
        portfolios: dict[str, list[dict[str, Any]]] = {}
        unparsed: list[int] = []
        for row_number, row in enumerate(reader, start=2):
            try:
                portfolio_name, item = _parse_row(row, mapping)
                portfolios.setdefault(portfolio_name, []).append(item)
            except (ValueError, TypeError):
                unparsed.append(row_number)
    return {"headers": headers, "mapping": mapping, "portfolios": portfolios,
            "unparsed_rows": unparsed}


def _parse_row(row: dict[str, Any], mapping: dict[str, str]) -> tuple[str, dict[str, Any]]:
    raw_symbol = (row.get(mapping["symbol"]) or "").strip().upper()
    raw_quantity = (row.get(mapping["quantity"]) or "").replace(",", "").strip()
    quantity = float(raw_quantity)
    if not raw_symbol or not quantity or not quantity.is_integer():
        raise ValueError("invalid ticker or quantity")
    symbol = resolve_symbol(raw_symbol, row.get(mapping.get("exchange", ""), ""))
    cost_raw = (row.get(mapping.get("avg_cost", "")) or "").replace(",", "").strip()
    avg_cost = float(cost_raw) if cost_raw else None
    portfolio_name = (row.get(mapping.get("portfolio", "")) or "").strip() or "Default"
    if not re.fullmatch(r"[A-Za-z0-9 _-]{1,50}", portfolio_name):
        raise ValueError("invalid portfolio name")
    item = {"symbol": symbol, "quantity": int(quantity), "avg_cost": avg_cost,
            "purchase_date": (row.get(mapping.get("purchase_date", "")) or None)}
    return portfolio_name, item


def resolve_symbol(symbol: str, exchange: str = "") -> str:
    """Resolve only from the locally bundled names/universe data; no guessing."""
    from niveshdristi.markets.context import (
        default_profile,
        exchange_suffixes,
        resolve_exchange_symbol,
    )

    value = symbol.strip().upper()
    if value.endswith(exchange_suffixes()):
        return value
    try:
        from niveshdristi.services.names_view import load_names

        names = load_names()
    except (OSError, ImportError):
        names = {}
    if value in names:
        local_exchange = str(names[value].get("exchange") or exchange).upper()
        return resolve_exchange_symbol(value, local_exchange, default_profile())
    return resolve_exchange_symbol(value, exchange, default_profile())


def preview(path: Path, custom: dict[str, str] | None = None) -> dict[str, Any]:
    parsed = parse_holdings(path, custom)
    return {"headers": parsed["headers"], "mapping": parsed["mapping"],
            "portfolio_count": len(parsed["portfolios"]),
            "holding_count": sum(map(len, parsed["portfolios"].values())),
            "unparsed_rows": parsed["unparsed_rows"]}


def save_import(parsed: dict[str, Any], source_name: str, target: Path | None = None) -> dict:
    """Atomically save private holdings and a history record without file contents."""
    root = target or user_data_dir()
    root.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(UTC).isoformat(timespec="seconds")
    portfolios = parsed["portfolios"]
    for name, rows in portfolios.items():
        safe = re.sub(r"[^A-Za-z0-9_-]+", "_", name).strip("_") or "Default"
        _atomic_json(root / f"portfolio_{safe}.json", {
            "portfolio": name, "holdings": rows, "source": "user file import",
            "source_name": Path(source_name).name,
            "imported_at": stamp,
        })
    history_path = root / "import_history.json"
    try:
        history = json.loads(history_path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        history = []
    history.append({"imported_at": stamp, "source_name": Path(source_name).name,
                    "portfolio_count": len(portfolios),
                    "holding_count": sum(map(len, portfolios.values())),
                    "unparsed_count": len(parsed["unparsed_rows"])})
    _atomic_json(history_path, history)
    return {"portfolio_count": len(portfolios),
            "holding_count": sum(map(len, portfolios.values())),
            "unparsed_rows": parsed["unparsed_rows"], "imported_at": stamp}


def _atomic_json(path: Path, value: Any) -> None:
    temporary: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w", encoding="utf-8", dir=path.parent,
            prefix=path.name + ".", suffix=".tmp", delete=False,
        ) as handle:
            temporary = Path(handle.name)
            json.dump(value, handle, ensure_ascii=False, indent=2)
            handle.write("\n")
        os.replace(temporary, path)
    finally:
        if temporary:
            temporary.unlink(missing_ok=True)
