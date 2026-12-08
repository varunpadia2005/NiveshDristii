"""Deterministic calculations for display-only personal portfolio analysis."""

from __future__ import annotations

from niveshdristi.services.personal_analytics import analyze_portfolio, load_policy, save_policy


def test_analysis_is_insufficient_without_price_and_exposes_formula():
    result = analyze_portfolio([{"symbol": "TCS.NS", "quantity": 4}], {})
    assert result["actions"][0]["action"] == "INSUFFICIENT DATA"
    assert result["diversification_score"] is None
    assert "Σ(weight_fraction²)" in result["diversification_formula"]


def test_weight_rules_tax_and_trigger_are_explicit():
    result = analyze_portfolio(
        [{"symbol": "TCS.NS", "quantity": 10, "avg_cost": 100,
          "purchase_date": "2020-01-01", "price_level_trigger": 150}],
        {"TCS.NS": {"price": 200, "sector": "Technology", "prices": [100, 110, 120, 200]}},
        benchmark_weights={"symbol": {"TCS.NS": 5}},
        policy={"max_single_weight_pct": 20, "ltcg_tax_rate_pct": 10},
    )
    assert result["actions"][0]["action"] == "TRIM"
    assert result["triggers"][0]["status"] == "user-defined trigger; not a prediction"
    assert result["holdings"][0]["estimated_tax"] == 100
    assert "verify current rates" in result["tax_estimate_label"]


def test_policy_is_editable_and_kept_at_requested_path(tmp_path):
    path = tmp_path / "policy.json"
    save_policy({"max_single_weight_pct": 17}, path)
    assert load_policy(path)["max_single_weight_pct"] == 17


def test_user_policy_can_create_review_and_event_level_triggers():
    result = analyze_portfolio(
        [{"symbol": "INFY.NS", "quantity": 1}],
        {"INFY.NS": {"price": 100}},
        policy={"sell_review_symbols": ["INFY.NS"],
                "triggers": {"INFY.NS": {"event": "results date", "price_level": 125}}},
    )
    assert result["actions"][0]["action"] == "SELL-REVIEW"
    assert result["triggers"][0]["event"] == "results date"
    assert result["triggers"][0]["status"] == "user-defined trigger; not a prediction"
