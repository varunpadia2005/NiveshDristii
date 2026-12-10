import json

from niveshdristi.services.personal_analytics import benchmark_sector_weights


def _store(tmp_path, rows):
    symbols = [row[0] for row in rows]
    (tmp_path / "universe_nifty50.json").write_text(
        json.dumps({"symbols": symbols}), encoding="utf-8")
    for symbol, sector, market_cap in rows:
        if sector is not None:
            (tmp_path / f"{symbol}_details.json").write_text(
                json.dumps({"profile": {"sector": sector}}), encoding="utf-8")
        if market_cap is not None:
            (tmp_path / f"{symbol}_fundamentals.json").write_text(
                json.dumps({"marketCap": market_cap}), encoding="utf-8")


def test_weights_are_market_cap_weighted(tmp_path):
    _store(tmp_path, [("AAA", "Tech", 300), ("BBB", "Finance", 100),
                      ("CCC", "Tech", 100)])
    result = benchmark_sector_weights(tmp_path)
    assert result["status"] == "ok"
    assert result["weights"] == {"Finance": 20, "Tech": 80}
    assert result["label"] == "approximation, 3 of 3 stocks covered"


def test_missing_sector_is_not_covered(tmp_path):
    _store(tmp_path, [("AAA", "Tech", 300), ("BBB", None, 100)])
    result = benchmark_sector_weights(tmp_path)
    assert result["coverage"] == {"covered": 1, "total": 2, "fraction": 0.5}
    assert result["status"] == "INSUFFICIENT DATA"


def test_missing_market_cap_is_not_covered(tmp_path):
    _store(tmp_path, [("AAA", "Tech", 300), ("BBB", "Finance", None)])
    result = benchmark_sector_weights(tmp_path)
    assert result["coverage"]["covered"] == 1
    assert result["weights"] == {}


def test_low_coverage_returns_fetch_command(tmp_path):
    _store(tmp_path, [("AAA", "Tech", 300), ("BBB", None, 100),
                      ("CCC", None, None), ("DDD", "Finance", 200)])
    result = benchmark_sector_weights(tmp_path, min_coverage=0.75)
    assert result["status"] == "INSUFFICIENT DATA"
    assert result["coverage"]["fraction"] == 0.5
    assert "python -m niveshdristi data store-yahoo --universe" in result["hint"]


def test_local_policy_sector_weights_override_computed_weights(tmp_path):
    _store(tmp_path, [("AAA", "Tech", 300), ("BBB", "Finance", 100)])
    policy = tmp_path / "analysis_policy.json"
    policy.write_text(json.dumps({"benchmark_weights": {"sector": {"Tech": 60,
                                                                          "Finance": 40}}}),
                      encoding="utf-8")
    result = benchmark_sector_weights(tmp_path, policy_file=policy)
    assert result["status"] == "ok"
    assert result["weights"] == {"Tech": 60, "Finance": 40}
    assert result["label"] == "user override"
