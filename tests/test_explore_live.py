"""Live quote refresh tests never open a socket or call Yahoo."""

from datetime import datetime

import pandas as pd
import pytest
from numpy import float64, int64

from niveshdristi.explore.live import LiveQuoteRefresher, _number, market_state
from niveshdristi.markets.context import profile_timezone

MARKET_TZ = profile_timezone()


class FakeTicker:
    fast_info = {"previous_close": 99, "year_high": 120, "year_low": 80}

    def history(self, **_kwargs):
        return pd.DataFrame({"Close": [100], "Open": [98], "High": [101],
                             "Low": [97], "Volume": [123]})


def test_requested_symbols_cache_batch_and_direct_handler(monkeypatch):
    tickers = []
    waits = []
    ticks = [0.0]

    def fetcher(symbol):
        tickers.append(symbol)
        return FakeTicker()

    refresher = LiveQuoteRefresher(fetcher, lambda: datetime(2026, 12, 7, 10, tzinfo=MARKET_TZ),
                                   lambda: ticks[0], waits.append, batch_size=2)
    from niveshdristi.explore import live
    from niveshdristi.webapi import server

    monkeypatch.setattr(live, "live_quotes", refresher)
    pending = server.call_service(
        "live/quotes", "unused", None, None,
        query="/api/live/quotes?symbols=RELIANCE,TCS,HDFCBANK",
    )
    assert pending['quotes'][0]['status'] == 'pending'
    refresher.refresh_once()
    response = server.call_service("live/quotes", "unused", None, None,
                                   query="/api/live/quotes?symbols=RELIANCE,TCS,HDFCBANK")
    assert [row['last'] for row in response['quotes']] == [100, 100, 100]
    assert tickers == ['HDFCBANK.NS', 'RELIANCE.NS', 'TCS.NS']
    assert waits == [1]
    refresher.refresh_once()
    assert len(tickers) == 3
    ticks[0] = 6
    refresher.get(['TCS'])
    refresher.refresh_once()
    assert len(tickers) == 4


def test_rate_limit_and_per_symbol_error():
    ticks = [0.0]
    def fetcher(symbol):
        if symbol == 'AAA.NS':
            raise RuntimeError('429 rate limit')
        raise OSError('synthetic network failure')
    refresher = LiveQuoteRefresher(fetcher, lambda: datetime(2026, 12, 7, 10, tzinfo=MARKET_TZ),
                                   lambda: ticks[0], lambda _: None)
    refresher.get(['AAA', 'BBB'])
    refresher.refresh_once()
    result = refresher.get(['AAA', 'BBB'])
    assert [row['status'] for row in result['quotes']] == ['rate_limited', 'error']
    assert result['refresh_after_s'] >= 60


def test_market_closed_and_symbol_cap():
    now = datetime(2026, 12, 6, 10, tzinfo=MARKET_TZ)
    assert market_state(now) == 'Market closed'
    refresher = LiveQuoteRefresher(lambda _: FakeTicker(), lambda: now, cap=1)
    assert refresher.get(['^NSEI'])['refresh_after_s'] == 60
    with pytest.raises(ValueError, match='at most 1'):
        refresher.get(['AAA', 'BBB'])


def test_closed_session_keeps_last_close_and_indices():
    intervals = []
    requested = []

    class ClosedTicker(FakeTicker):
        def history(self, **kwargs):
            intervals.append(kwargs['interval'])
            return super().history(**kwargs)

    def fetcher(symbol):
        requested.append(symbol)
        return ClosedTicker()

    closed = datetime(2026, 12, 6, 10, tzinfo=MARKET_TZ)
    refresher = LiveQuoteRefresher(fetcher, lambda: closed, lambda: 0.0,
                                   lambda _: None)
    refresher.get(['^NSEI', '^BSESN', '^NSEBANK'])
    refresher.refresh_once()
    response = refresher.get(['^NSEI', '^BSESN', '^NSEBANK'])
    assert response['market_state'] == 'Market closed'
    assert response['refresh_after_s'] == 60
    assert set(requested) == {'^NSEI', '^BSESN', '^NSEBANK'}
    assert intervals == ['1d', '1d', '1d']
    for row in response['quotes']:
        assert row['last'] == 100
        assert row['day_range'] == {'low': 97, 'high': 101}
        assert row['fifty_two_week_range'] == {'low': 80, 'high': 120}
        assert row['updated_at']
        assert row['freshness_label'] == 'DELAYED / UNVERIFIED'


def test_known_holiday_is_closed():
    assert market_state(datetime(2024, 1, 26, 10, tzinfo=MARKET_TZ)) == 'Market closed'


@pytest.mark.parametrize(('value', 'expected'), [
    (1, 1.0), (1.5, 1.5), (float64(2.5), 2.5), (int64(3), 3.0),
    (float('nan'), None), (float('inf'), None),
    (None, None), ('4.5', None), (True, None),
])
def test_number_accepts_only_finite_real_values(value, expected):
    assert _number(value) == expected
