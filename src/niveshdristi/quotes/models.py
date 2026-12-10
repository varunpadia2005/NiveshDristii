"""Quote value object and request validation."""

from __future__ import annotations

import math
import re
from dataclasses import asdict, dataclass
from datetime import datetime
from typing import Any, cast

from niveshdristi.quotes.errors import SymbolValidationError
from niveshdristi.quotes.redaction import Redactor

_SYMBOL = re.compile(r"^[A-Z0-9&-]{1,20}$")


@dataclass(frozen=True, slots=True)
class Quote:
    symbol: str
    exchange: str
    last: float
    change: float
    change_pct: float
    open: float | None
    high: float | None
    low: float | None
    prev_close: float | None
    volume: int | None
    exchange_timestamp: datetime | None
    fetched_at: datetime
    source: str
    freshness_label: str

    def __post_init__(self) -> None:
        if not _SYMBOL.fullmatch(self.symbol):
            raise SymbolValidationError(f"invalid quote symbol: {self.symbol!r}")
        if not self.exchange.strip():
            raise ValueError("exchange must not be empty")
        numeric = (self.last, self.change, self.change_pct, self.open,
                   self.high, self.low, self.prev_close)
        if any(value is not None and not math.isfinite(value) for value in numeric):
            raise ValueError("quote numeric fields must be finite")
        if self.volume is not None and self.volume < 0:
            raise ValueError("quote volume must be non-negative")
        if not self.source or not self.freshness_label:
            raise ValueError("quote source and freshness label are required")

    def to_dict(self, redactor: Redactor | None = None) -> dict[str, Any]:
        result = asdict(self)
        safe = redactor or Redactor.from_environment()
        return cast(dict[str, Any], safe.redact_value(result))


def validate_symbols(symbols: list[str] | tuple[str, ...]) -> list[str]:
    if not symbols:
        raise SymbolValidationError("at least one symbol is required")
    if len(symbols) > 50:
        raise SymbolValidationError("at most 50 symbols are allowed per request")
    normalized: list[str] = []
    for symbol in symbols:
        candidate = symbol.strip().upper()
        if not _SYMBOL.fullmatch(candidate):
            raise SymbolValidationError(f"invalid quote symbol: {symbol!r}")
        normalized.append(candidate)
    return normalized
