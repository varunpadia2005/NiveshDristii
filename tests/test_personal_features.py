from datetime import date

import pytest

from niveshdristi.services.personal_features import (
    build_goal_fan_chart,
    build_portfolio_radar,
    build_time_machine,
)


def test_time_machine_uses_current_quantity_and_stored_closes() -> None:
    result = build_time_machine(
        {
            "AAA": [{"date": "2026-01-01", "close": 10}, {"date": "2026-01-02", "close": 20}],
            "BBB": [{"date": "2026-01-01", "close": 20}, {"date": "2026-01-02", "close": 10}],
        },
        {"AAA": 2, "BBB": 1},
        {"AAA": "Technology", "BBB": "Health"},
        5,
    )

    assert result["status"] == "ok"
    assert [point["value"] for point in result["series"]] == [45, 55]
    assert result["series"][0]["sectors"] == {
        "Technology": 20 / 45 * 100,
        "Health": 20 / 45 * 100,
        "Cash": 5 / 45 * 100,
    }
    assert result["cash_included"] is True


def test_time_machine_is_insufficient_without_each_holding_history() -> None:
    result = build_time_machine({}, {"AAA": 2}, {"AAA": None}, None)

    assert result["status"] == "INSUFFICIENT DATA"
    assert result["series"] == []
    assert "refresh-data" in result["fix_command"]


def test_zero_volatility_goal_fan_is_hand_computable() -> None:
    goal = {
        "linked_value": 100,
        "target_amount": 150,
        "target_date": "2026-03-01",
        "assumed_return_annual_pct": 12,
        "monthly_contribution": 10,
    }

    result = build_goal_fan_chart(goal, 0, as_of=date(2026, 1, 1))

    assert result["status"] == "ok"
    assert len(result["series"]) == 3
    assert result["series"][0]["p50"] == 100
    assert result["series"][1]["p50"] == 111
    assert result["series"][2]["p50"] == pytest.approx(122.11)
    assert result["series"][2]["p10"] == result["series"][2]["p90"]
    assert result["assumptions"]["paths"] == 1000


def test_goal_fan_is_fixed_seed_and_requires_volatility() -> None:
    goal = {
        "linked_value": 100,
        "target_amount": 200,
        "target_date": "2027-01-01",
        "assumed_return_annual_pct": 8,
        "monthly_contribution": 0,
    }
    one = build_goal_fan_chart(goal, 15, as_of=date(2026, 1, 1))
    two = build_goal_fan_chart(goal, 15, as_of=date(2026, 1, 1))
    missing = build_goal_fan_chart(goal, None, as_of=date(2026, 1, 1))

    assert one == two
    assert all(point["p10"] <= point["p50"] <= point["p90"] for point in one["series"])
    assert missing["status"] == "INSUFFICIENT DATA"
    assert missing["series"] == []


def test_portfolio_radar_axes_use_named_formulas() -> None:
    result = build_portfolio_radar(
        [
            {"quantity": 1, "weight_pct": 75, "momentum_pct": 20,
             "trailingPE": 9, "priceToBook": 3},
            {"quantity": 1, "weight_pct": 25, "momentum_pct": 0},
        ],
        50,
        30,
    )
    values = {axis["label"]: axis["value"] for axis in result["axes"]}

    assert result["status"] == "ok"
    assert values == {
        "Diversification": 50,
        "Volatility control": 70,
        "Valuation proxy": 17.5,
        "Momentum": 55,
        "Lower concentration": 25,
    }
    assert all(axis["formula"] for axis in result["axes"])


def test_portfolio_radar_leaves_missing_metrics_null() -> None:
    result = build_portfolio_radar([{"quantity": 1}], None, None)

    assert result["status"] == "INSUFFICIENT DATA"
    assert all(axis["value"] is None for axis in result["axes"])
