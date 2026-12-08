"""Market-neutral access to profile, calendar, symbol and display rules."""

from __future__ import annotations

import re
from datetime import datetime
from functools import lru_cache
from pathlib import Path
from zoneinfo import ZoneInfo

from niveshdristi.markets import IN_NSE_PROFILE
from niveshdristi.markets.registry import MarketProfile, get_registry


def default_profile() -> MarketProfile:
    """Return the project's configured default market profile."""
    return IN_NSE_PROFILE


def profile_for_currency(currency_code: str) -> MarketProfile | None:
    return next((profile for profile in get_registry().profiles()
                 if profile.currency.casefold() == currency_code.casefold()), None)


def profile_timezone(profile: MarketProfile | None = None) -> ZoneInfo:
    return ZoneInfo((profile or default_profile()).timezone)


@lru_cache(maxsize=16)
def _calendar(path_text: str) -> tuple[frozenset[str], frozenset[int]]:
    path = Path(path_text)
    try:
        text = path.read_text(encoding="utf-8")
    except OSError:
        return frozenset(), frozenset()
    years = re.search(r"years_covered:\s*\[([^]]+)\]", text)
    section = text.split("holidays:", 1)[-1].split("muhurat_sessions:", 1)[0]
    dates = frozenset(re.findall(r'^\s*-\s*"(\d{4}-\d{2}-\d{2})"', section, re.M))
    covered = frozenset(
        int(year) for year in re.findall(r"\d{4}", years.group(1))
    ) if years else frozenset()
    return dates, covered


def market_holidays(profile: MarketProfile | None = None) -> tuple[frozenset[str], frozenset[int]]:
    selected = profile or default_profile()
    if selected.calendar_path is None:
        return frozenset(), frozenset()
    return _calendar(selected.calendar_path)


def market_state(now: datetime, profile: MarketProfile | None = None) -> str:
    selected = profile or default_profile()
    local = now.astimezone(profile_timezone(selected))
    holidays, covered_years = market_holidays(selected)
    if local.weekday() >= 5:
        return "Market closed"
    if local.year in covered_years and local.date().isoformat() in holidays:
        return "Market closed"
    opened, closed = selected.session.open, selected.session.close
    if opened is not None and closed is not None and opened <= local.time() < closed:
        return "Session hours (holiday status unverified)"
    return "Market closed"


def exchange_suffixes(profile: MarketProfile | None = None) -> tuple[str, ...]:
    selected = profile or default_profile()
    return tuple(suffix for suffix in selected.exchange_suffixes.values() if suffix)


def provider_symbol(
    symbol: str, provider: str = "yfinance", profile: MarketProfile | None = None
) -> str:
    selected = profile or default_profile()
    if symbol in selected.index_symbols or symbol.endswith(exchange_suffixes(selected)):
        return symbol
    return symbol + selected.provider_suffixes.get(provider, "")


def strip_exchange_suffix(symbol: str, profile: MarketProfile | None = None) -> str:
    return next((symbol[:-len(suffix)] for suffix in exchange_suffixes(profile)
                 if symbol.endswith(suffix)), symbol)


def resolve_exchange_symbol(
    symbol: str, exchange: str = "", profile: MarketProfile | None = None
) -> str:
    selected = profile or default_profile()
    value = symbol.strip().upper()
    suffixes = exchange_suffixes(selected)
    if any(value.endswith(suffix) for suffix in suffixes):
        return value
    normalized_exchange = exchange.upper()
    canonical = next((target for alias, target in sorted(
        selected.exchange_aliases.items(), key=lambda item: len(item[0]), reverse=True
    ) if alias in normalized_exchange), selected.default_exchange)
    suffix = selected.exchange_suffixes.get(canonical, "")
    return value + suffix if suffix else value


def valid_market_symbol(symbol: str, profile: MarketProfile | None = None) -> bool:
    selected = profile or default_profile()
    if symbol in market_data_index_symbols(selected):
        return True
    if not re.fullmatch(r"[A-Z0-9&-]{1,20}(?:\.[A-Z]{1,4})?", symbol):
        return False
    suffix = symbol.rpartition(".")[2] if "." in symbol else ""
    return not suffix or f".{suffix}" in exchange_suffixes(selected)


def market_index_symbols(profile: MarketProfile | None = None) -> tuple[str, ...]:
    return (profile or default_profile()).index_symbols


def market_data_index_symbols(profile: MarketProfile | None = None) -> tuple[str, ...]:
    selected = profile or default_profile()
    return tuple(
        symbol
        for symbol in dict.fromkeys((*selected.index_symbols, selected.volatility_index_symbol))
        if symbol
    )
