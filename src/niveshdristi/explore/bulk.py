"""Explicit bulk Yahoo fetch into the display-only Explorer store."""
from __future__ import annotations

import json
import math
import os
import time
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, TypedDict

from niveshdristi.explore.service import _write_cache, validate_symbol

FIELDS = ('trailingPE', 'forwardPE', 'priceToBook', 'bookValue', 'marketCap',
          'dividendYield', 'returnOnEquity', 'debtToEquity', 'trailingEps',
          'fiftyTwoWeekHigh', 'fiftyTwoWeekLow')
SOURCE = 'Yahoo Finance via yfinance, unverified, possibly delayed'


def _optional(ticker, name: str):
    try:
        return getattr(ticker, name)
    except Exception:
        return None


def _frame(value):
    if value is None or not hasattr(value, 'to_json') or value.empty:
        return None
    try:
        return json.loads(value.to_json(orient='split', date_format='iso'))
    except (ValueError, TypeError):
        return None


def _details(ticker, info: dict, fetched_at: str) -> dict:
    frames = {
        'income_yearly': 'financials',
        'income_quarterly': 'quarterly_financials',
        'balance_yearly': 'balance_sheet',
        'balance_quarterly': 'quarterly_balance_sheet',
        'cashflow_yearly': 'cashflow',
        'cashflow_quarterly': 'quarterly_cashflow',
        'institutional_holders': 'institutional_holders',
        'insider_transactions': 'insider_transactions',
        'recommendations': 'recommendations',
        'events': 'actions',
    }
    analyst_fields = ('recommendationKey', 'recommendationMean',
                      'numberOfAnalystOpinions', 'targetMeanPrice',
                      'targetHighPrice', 'targetLowPrice', 'targetMedianPrice')
    ownership_fields = ('heldPercentInsiders', 'heldPercentInstitutions')
    result: dict[str, Any] = {
        'profile': {name: info.get(name) for name in
                    ('longName', 'sector', 'industry', 'faceValue', 'quoteType')},
        'analyst': {name: info.get(name) for name in analyst_fields},
        'ownership': {name: info.get(name) for name in ownership_fields},
        'financials': {}, 'news': None, 'source': SOURCE,
        'fetched_at': fetched_at,
    }
    for key, attribute in frames.items():
        value = _frame(_optional(ticker, attribute))
        if key in ('institutional_holders', 'insider_transactions'):
            result['ownership'][key] = value
        elif key == 'recommendations':
            result['analyst'][key] = value
        elif key == 'events':
            result[key] = value
        else:
            result['financials'][key] = value
    news = _optional(ticker, 'news')
    if isinstance(news, list):
        result['news'] = json.loads(json.dumps(news[:20], default=str))
    return result


class FetchReport(TypedDict):
    ok: int
    failed: int
    skipped: int
    errors: list[dict[str, str]]
    source: str


def write_universe(name: str, symbols: list[str], store: Path) -> Path:
    if name not in ("nifty50", "nifty100"):
        raise ValueError("only configured nifty50 and nifty100 lists are stored")
    store.mkdir(parents=True, exist_ok=True)
    path = store / f"universe_{name}.json"
    temporary = path.with_suffix(".tmp")
    payload = {"name": name, "symbols": [validate_symbol(item) for item in symbols],
               "source": "project universe configuration",
               "fetched_at": datetime.now(UTC).isoformat(timespec="seconds")}
    temporary.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    os.replace(temporary, path)
    return path


def _checked_history(frame):
    if frame is None or frame.empty:
        raise ValueError('no daily history returned')
    return frame


def _checked_info(info):
    if not isinstance(info, dict):
        raise TypeError('fundamentals response is not a dict')
    return info


def read_fundamentals(symbol: str, store: Path) -> dict | None:
    from niveshdristi.markets.context import market_data_index_symbols

    indices = set(market_data_index_symbols())
    safe = _store_symbol(symbol, indices)
    path = store / f'{safe}_fundamentals.json'
    try:
        value = json.loads(path.read_text(encoding='utf-8'))
        return value if isinstance(value, dict) else None
    except (OSError, ValueError):
        return None


def _store_symbol(symbol: str, indices: set[str]) -> str:
    from niveshdristi.markets.context import (
        provider_symbol,
        strip_exchange_suffix,
        valid_market_symbol,
    )

    value = symbol.strip().upper()
    if value in indices and valid_market_symbol(value):
        return value
    if not valid_market_symbol(value):
        return validate_symbol(value)
    base = validate_symbol(strip_exchange_suffix(value))
    if value == provider_symbol(base):
        return base
    return value


def fetch_bulk(symbols: list[str], store: Path, *, period: str = '1y',
               max_age_hours: float = 12, limit: int | None = None,
               fetcher=None, sleep=time.sleep, clock=time.time,
               batch_size: int = 5) -> FetchReport:
    if period not in ('1y', '2y', '3y', '5y') or max_age_hours < 0 or batch_size < 1:
        raise ValueError('invalid period, max age or batch size')
    if limit is not None and limit < 1:
        raise ValueError('limit must be positive')
    if fetcher is None:
        import yfinance as yf

        def fetcher(symbol, span):
            return yf.Ticker(symbol)
    from niveshdristi.markets.context import market_data_index_symbols, provider_symbol

    indices = set(market_data_index_symbols())
    safe_symbols = list(dict.fromkeys(_store_symbol(symbol, indices) for symbol in symbols))
    selected = safe_symbols[:limit] if limit else safe_symbols
    report: FetchReport = {'ok': 0, 'failed': 0, 'skipped': 0,
                           'errors': [], 'source': SOURCE}
    store.mkdir(parents=True, exist_ok=True)
    for index, symbol in enumerate(selected):
        meta_path = store / f'{symbol}_meta.json'
        fundamentals_path = store / f'{symbol}_fundamentals.json'
        details_path = store / f'{symbol}_details.json'
        csv_path = store / f'{symbol}.csv'
        if all(p.is_file() for p in (meta_path, fundamentals_path, details_path, csv_path)):
            try:
                meta = json.loads(meta_path.read_text(encoding='utf-8'))
                if clock() - float(meta['fetched_epoch']) < max_age_hours * 3600:
                    report['skipped'] += 1
                    continue
            except (ValueError, KeyError, OSError):
                pass
        if index and index % batch_size == 0:
            sleep(2)
        for attempt in range(3):
            try:
                provider = symbol if symbol in indices else provider_symbol(symbol)
                ticker = fetcher(provider, period)
                frame = _checked_history(
                    ticker.history(period=period, interval='1d', auto_adjust=False)
                )
                info = _checked_info(ticker.info)
                bars = []
                for day, row in frame.iterrows():
                    bars.append({'date': day.strftime('%Y-%m-%d'),
                                 'open': float(row['Open']), 'high': float(row['High']),
                                 'low': float(row['Low']), 'close': float(row['Close']),
                                 'volume': int(row['Volume'])})
                fetched_at = datetime.now(UTC).isoformat(timespec='seconds')
                values: dict[str, float | str | None] = {}
                for field in FIELDS:
                    value = info.get(field)
                    values[field] = (float(value) if isinstance(value, (int, float))
                                     and not isinstance(value, bool) and math.isfinite(value)
                                     else None)
                values['source'] = SOURCE
                values['fetched_at'] = fetched_at
                details = _details(ticker, info, fetched_at)
                tmp = fundamentals_path.with_suffix('.tmp')
                details_tmp = details_path.with_suffix('.tmp')
                tmp.write_text(json.dumps(values, indent=2) + '\n', encoding='utf-8')
                details_tmp.write_text(json.dumps(details, indent=2) + '\n', encoding='utf-8')
                _write_cache(store, symbol, bars, provider, fetched_at)
                os.replace(tmp, fundamentals_path)
                os.replace(details_tmp, details_path)
                report['ok'] += 1
                break
            except Exception as exc:
                if attempt < 2:
                    sleep(2 ** attempt)
                else:
                    report['failed'] += 1
                    report['errors'].append({'ticker': symbol, 'error': str(exc)})
    return report
