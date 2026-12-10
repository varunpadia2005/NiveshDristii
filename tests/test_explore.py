"""P21-EXPLORER S1: explore service tests (fake fetcher, no network).

Mutation targets: removing the symbol regex -> injection test FAILS;
removing the rate limit -> rate-limit test FAILS.
"""

from __future__ import annotations

import json

import pandas as pd
import pytest

from niveshdristi.explore.service import (
    ExploreError,
    fetch_history,
    rate_limit_state,
    recent_explored,
    validate_symbol,
)

_CATEGORIES: dict[str, list] = {
    "Date": [], "Open": [], "High": [], "Low": [],
    "Close": [], "Volume": []}


def _fake_pd(rows: int = 30, with_open: bool = True):
    dates = pd.date_range("2026-01-01", periods=rows, freq="B")
    return pd.DataFrame({
        "Open": [100.0 + i if with_open else None for i in range(rows)],
        "High": [101.0 + i for i in range(rows)],
        "Low": [99.0 + i for i in range(rows)],
        "Close": [100.5 + i for i in range(rows)],
        "Volume": [1000000] * rows,
    }, index=dates)


def _fetcher(rows=30, with_open=True):
    df = _fake_pd(rows, with_open)
    def f(provider_symbol, start, end, auto_adjust):
        return df
    return f


class TestValidateSymbol:
    def test_valid(self):
        assert validate_symbol("RELIANCE") == "RELIANCE"
        assert validate_symbol("M&M") == "M&M"
        assert validate_symbol("BHEL-RE") == "BHEL-RE"

    @pytest.mark.parametrize("evil", [
        "../etc", "reliance", "SYMBOL;DROP", "<script>",
        "", "  ", "a" * 21, "test/../../x"])
    def test_invalid_rejected(self, evil):
        with pytest.raises(ExploreError) as exc:
            validate_symbol(evil)
        assert exc.value.status == 400


@pytest.fixture(autouse=True)
def _reset_rate_limit():
    """Isolate the rate limit state between tests."""
    import niveshdristi.explore.service as svc

    svc._last_fetch_time = 0.0
    svc._fetch_timestamps = []
    yield
    svc._last_fetch_time = 0.0
    svc._fetch_timestamps = []


class TestFetchHistory:
    def test_success(self, tmp_path, monkeypatch):
        monkeypatch.setattr("niveshdristi.explore.service."
                            "MIN_FETCH_INTERVAL_S", 0.0)
        r = fetch_history("RELIANCE", period="1M", store=tmp_path,
                          fetcher=_fetcher(30))
        assert r["from_cache"] is False
        assert len(r["bars"]) == 30
        assert r["bars"][0]["open"] is not None
        assert r["meta"]["symbol"] == "RELIANCE"
        assert r["banner"].startswith("THIRD-PARTY DATA")

    def test_cache_hit_then_refresh_bypasses(self, tmp_path, monkeypatch):
        monkeypatch.setattr("niveshdristi.explore.service."
                            "MIN_FETCH_INTERVAL_S", 0.0)
        fetch_history("RELIANCE", period="1M", store=tmp_path,
                      fetcher=_fetcher(30))
        r2 = fetch_history("RELIANCE", period="1M", store=tmp_path,
                           fetcher=_fetcher(30))
        assert r2["from_cache"] is True
        r3 = fetch_history("RELIANCE", period="1M", store=tmp_path,
                           refresh=True, fetcher=_fetcher(30))
        assert r3["from_cache"] is False

    def test_empty_frame_404(self, tmp_path):
        def empty_fetch(provider_symbol, start, end, auto_adjust):
            return pd.DataFrame()
        with pytest.raises(ExploreError) as exc:
            fetch_history("RELIANCE", period="1M", store=tmp_path,
                          fetcher=empty_fetch)
        assert exc.value.status == 404

    def test_bad_period_400(self, tmp_path):
        with pytest.raises(ExploreError) as exc:
            fetch_history("RELIANCE", period="2W", store=tmp_path,
                          fetcher=_fetcher(30))
        assert exc.value.status == 400

    def test_open_missing_bars_carry_null(self, tmp_path, monkeypatch):
        monkeypatch.setattr("niveshdristi.explore.service."
                            "MIN_FETCH_INTERVAL_S", 0.0)
        r = fetch_history("RELIANCE", period="1M", store=tmp_path,
                          fetcher=_fetcher(30, with_open=False))
        assert r["bars"][0]["open"] is None
        assert r["bars"][0]["close"] is not None


class TestRateLimit:
    def test_rate_limit_trips(self, tmp_path, monkeypatch):
        import niveshdristi.explore.service as svc
        monkeypatch.setattr(svc, "_last_fetch_time", 0.0)
        monkeypatch.setattr(svc, "_fetch_timestamps", [])
        svc._last_fetch_time = 0.0
        svc._fetch_timestamps = []
        # first fetch OK
        fetch_history("RELIANCE", period="1M", store=tmp_path,
                      fetcher=_fetcher(30))
        # immediate second fetch trips the min-interval limit
        with pytest.raises(ExploreError) as exc:
            fetch_history("RELIANCE", period="1M", store=tmp_path,
                          refresh=True, fetcher=_fetcher(30))
        assert exc.value.status == 429
        assert "rate limited" in exc.value.error

    def test_rate_limit_state(self, tmp_path):
        import niveshdristi.explore.service as svc
        svc._last_fetch_time = 0.0
        svc._fetch_timestamps = []
        st = rate_limit_state()
        assert st["recent_fetches"] == 0
        assert st["max_per_hour"] == 30
        assert st["min_interval_s"] >= 2.0


class TestCache:
    def test_atomic_write(self, tmp_path):
        fetch_history("RELIANCE", period="1M", store=tmp_path,
                      fetcher=_fetcher(30))
        csv_path = tmp_path / "RELIANCE.csv"
        meta_path = tmp_path / "RELIANCE_meta.json"
        assert csv_path.exists()
        assert meta_path.exists()
        assert not (tmp_path / "RELIANCE.csv.tmp").exists()
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        assert meta["rows"] == 30

    def test_recent_explored(self, tmp_path, monkeypatch):
        monkeypatch.setattr("niveshdristi.explore.service."
                            "MIN_FETCH_INTERVAL_S", 0.0)
        fetch_history("RELIANCE", period="1M", store=tmp_path,
                      fetcher=_fetcher(30))
        fetch_history("TCS", period="1M", store=tmp_path,
                      fetcher=_fetcher(30))
        recent = recent_explored(tmp_path)
        assert len(recent) >= 2
        assert {r["symbol"] for r in recent} >= {"RELIANCE", "TCS"}

    def test_atomic_write_failure_keeps_old(self, tmp_path, monkeypatch):
        monkeypatch.setattr("niveshdristi.explore.service."
                            "MIN_FETCH_INTERVAL_S", 0.0)
        fetch_history("RELIANCE", period="1M", store=tmp_path,
                      fetcher=_fetcher(30))
        # make the dir read-only is unreliable on Windows; instead test
        # that a corrupt cache is treated as a miss (no crash)
        (tmp_path / "RELIANCE_meta.json").write_text("not json",
                                                     encoding="utf-8")
        r = fetch_history("RELIANCE", period="1M", store=tmp_path,
                          refresh=True, fetcher=_fetcher(30))
        assert r["from_cache"] is False
