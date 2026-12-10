"""Yahoo display store tests use synthetic rows and no network."""
from datetime import datetime

import pandas as pd

from niveshdristi.explore.bulk import FIELDS, SOURCE, fetch_bulk, read_fundamentals


class Ticker:
    def __init__(self, info=None, error=None):
        self.info = info or {}
        self.error = error

    def history(self, **kwargs):
        if self.error:
            raise self.error
        return pd.DataFrame({'Open': [99], 'High': [102], 'Low': [98],
                             'Close': [100], 'Volume': [123]},
                            index=[datetime(2026, 1, 2)])


def test_success_null_schema_and_cache(tmp_path):
    calls = []
    def fetcher(symbol, period):
        calls.append(symbol)
        return Ticker({'trailingPE': 12.5})
    report = fetch_bulk(['RELIANCE'], tmp_path, fetcher=fetcher, sleep=lambda _: None)
    assert report['ok'] == 1
    assert report['failed'] == 0
    facts = read_fundamentals('RELIANCE', tmp_path)
    assert facts['source'] == SOURCE
    assert facts['trailingPE'] == 12.5
    assert all(name in facts for name in FIELDS)
    assert facts['priceToBook'] is None
    assert (tmp_path / 'RELIANCE.csv').is_file()
    assert (tmp_path / 'RELIANCE_meta.json').is_file()
    again = fetch_bulk(['RELIANCE'], tmp_path, fetcher=fetcher, sleep=lambda _: None)
    assert again['skipped'] == 1
    assert calls == ['RELIANCE.NS']


def test_error_one_ticker_does_not_stop_others(tmp_path):
    def fetcher(symbol, period):
        return Ticker(error=OSError('synthetic network error')) if symbol == 'AAA.NS' else Ticker()
    waits = []
    report = fetch_bulk(['AAA', 'BBB'], tmp_path, fetcher=fetcher, sleep=waits.append)
    assert report['failed'] == 1
    assert report['ok'] == 1
    assert report['errors'][0]['ticker'] == 'AAA'
    assert waits == [1, 2]


def test_rate_limit_error_retries(tmp_path):
    attempts = []
    def fetcher(symbol, period):
        attempts.append(symbol)
        if len(attempts) == 1:
            return Ticker(error=RuntimeError('synthetic rate limit'))
        return Ticker()
    report = fetch_bulk(['AAA'], tmp_path, fetcher=fetcher, sleep=lambda _: None)
    assert report['ok'] == 1
    assert len(attempts) == 2
