"""Offline instrument master import with header discovery and provenance."""

from __future__ import annotations

import csv
import hashlib
import io
import json
from datetime import UTC, datetime
from pathlib import Path

from niveshdristi.names.parse import NamesParseError, merge, parse_bse, parse_nse
from niveshdristi.names.refresh import (
    CSV_HEADER,
    NamesRefreshError,
    _atomic_write,
    _sanity,
)

ALIASES = {
    "ticker": ("symbol", "ticker", "scripid", "securityid", "tradingsymbol"),
    "name": ("nameofcompany", "companyname", "securityname", "scripname", "name"),
    "isin": ("isinnumber", "isin", "isincode"),
    "code": ("scripcode", "securitycode", "bsecode"),
    "series": ("series", "group", "instrumenttype"),
    "status": ("status",),
    "segment": ("segment", "instrument"),
    "exchange": ("exchange", "exchseg"),
}


class NamesImportError(NamesRefreshError):
    """A file has no recognized equity layout; no stored data was changed."""


def preview(path: Path) -> dict:
    try:
        reader = csv.reader(io.StringIO(path.read_text(encoding="utf-8-sig")))
        return {
            "header": next(reader, []),
            "first_rows": [row for _, row in zip(range(3), reader, strict=False)],
        }
    except (OSError, UnicodeError, csv.Error) as exc:
        raise NamesImportError("cannot read UTF-8 instrument CSV") from exc


def parse_master(text: str, exchange: str = "auto") -> list[dict]:
    if exchange.lower() not in ("nse", "bse", "auto"):
        raise NamesImportError("exchange must be nse, bse or auto")
    reader = csv.DictReader(io.StringIO(text.lstrip("\ufeff")))
    header = reader.fieldnames or []
    normalized = {"".join(c for c in h.lower() if c.isalnum()): h for h in header}
    columns = {
        key: next((normalized[a] for a in aliases if a in normalized), "")
        for key, aliases in ALIASES.items()
    }
    if not columns["ticker"] or not columns["name"] or not columns["isin"]:
        raise NamesImportError(
            f"columns found: {header}; expected symbol/ticker/ScripId, "
            "company/security name, ISIN; plus series/group or equity segment"
        )
    parsed = []
    for raw in reader:

        def cell(key: str, raw: dict = raw) -> str:
            return (raw.get(columns[key], "") or "").strip()

        market = exchange.upper()
        if market == "AUTO":
            market = cell("exchange").upper() or ("BSE" if columns["code"] else "NSE")
        if market not in ("NSE", "BSE"):
            raise NamesImportError("unrecognized exchange in instrument row")
        series = cell("series").upper()
        segment = cell("segment").upper()
        if not series and segment not in ("EQ", "EQUITY", "NSE_EQ", "BSE_EQ"):
            raise NamesImportError(
                "equity classification missing: require series/group or equity segment"
            )
        if segment and segment not in ("EQ", "EQUITY", "NSE_EQ", "BSE_EQ"):
            continue
        if series and series not in ("EQ", "BE", "BZ", "A", "B", "T", "X", "XT", "Z"):
            continue
        if cell("status") and cell("status").upper() not in ("ACTIVE", "A", "LISTED"):
            continue
        stream = io.StringIO()
        writer = csv.writer(stream)
        if market == "NSE":
            writer.writerow(["SYMBOL", "NAME OF COMPANY", "SERIES", "ISIN NUMBER"])
            writer.writerow([cell("ticker"), cell("name"), series or "EQ", cell("isin")])
            parsed.extend(parse_nse(stream.getvalue()))
        else:
            writer.writerow(["ScripCode", "ScripId", "ScripName", "ISIN", "Status"])
            writer.writerow([cell("code"), cell("ticker"), cell("name"), cell("isin"), "Active"])
            parsed.extend(parse_bse(stream.getvalue()))
    if not parsed:
        raise NamesImportError("no equity rows found in instrument file")
    return parsed


def import_names(path: Path, store: Path, exchange: str = "auto", dry_run: bool = False) -> dict:
    try:
        content = path.read_bytes()
        rows = parse_master(content.decode("utf-8-sig"), exchange)
        retrieved = datetime.fromtimestamp(path.stat().st_mtime, UTC).isoformat()
    except (OSError, UnicodeError, NamesParseError) as exc:
        raise NamesImportError("cannot parse instrument file") from exc
    old = store / "company_names.csv"
    if old.exists():
        rows = list(csv.DictReader(io.StringIO(old.read_text(encoding="utf-8")))) + rows
    merged = merge(rows)
    previous = None
    if (store / "names_meta.json").exists():
        previous = json.loads((store / "names_meta.json").read_text(encoding="utf-8")).get(
            "merged_total"
        )
    sources = {
        market: {"rows": sum(r["exchange"] == market for r in rows)} for market in ("NSE", "BSE")
    }
    report = {
        **merged,
        "sources": sources,
        "merged_total": len(merged["rows"]),
        "source": "file",
        "filename": path.name,
        "sha256": hashlib.sha256(content).hexdigest(),
        "retrieved_at": retrieved,
        "dry_run": dry_run,
    }
    # Production writes retain the existing truncation/duplicate sanity gate.
    # Dry-run previews permit tiny fixtures and partial exchange files for review.
    if not dry_run:
        _sanity(report, previous, minimum_nse=1000 if sources["NSE"]["rows"] else 0)
        for row in merged["rows"]:
            row["source"] = "file"
        output = io.StringIO(newline="")
        writer = csv.DictWriter(output, fieldnames=CSV_HEADER.split(","), extrasaction="ignore")
        writer.writeheader()
        writer.writerows({**r, "retrieved_at": retrieved} for r in merged["rows"])
        csv_text = output.getvalue()
        store.mkdir(parents=True, exist_ok=True)
        _atomic_write(old, csv_text)
        _atomic_write(store / "names_meta.json", json.dumps(report, ensure_ascii=False, indent=2))
    return report
