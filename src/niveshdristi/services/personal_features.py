"""Deterministic display-only portfolio history and goal simulations."""

from __future__ import annotations

import math
import random
from datetime import date
from typing import Any


def build_time_machine(
    histories: dict[str, list[dict[str, Any]]],
    quantities: dict[str, float],
    sectors: dict[str, str | None],
    cash: float | None,
) -> dict[str, Any]:
    """Revalue today's holdings against stored closes; this is not actual return history."""
    missing = [symbol for symbol in quantities if not histories.get(symbol)]
    if missing:
        return {
            "status": "INSUFFICIENT DATA",
            "reason": "stored daily closes are missing for one or more current holdings",
            "series": [],
            "fix_command": 'python -m niveshdristi portfolio refresh-data --portfolio "<name>"',
        }
    maps = {
        symbol: {
            str(row["date"]): float(row["close"])
            for row in histories[symbol]
            if isinstance(row.get("date"), str)
            and isinstance(row.get("close"), (int, float))
            and math.isfinite(float(row["close"]))
        }
        for symbol in quantities
    }
    if not maps or any(not prices for prices in maps.values()):
        common: set[str] = set()
    else:
        common = set.intersection(*(set(prices) for prices in maps.values()))
    series = []
    for stamp in sorted(common):
        sector_values: dict[str, float] = {}
        for symbol, prices in maps.items():
            sector = sectors.get(symbol) or "Unmapped"
            sector_values[sector] = (
                sector_values.get(sector, 0.0) + prices[stamp] * quantities[symbol]
            )
        if cash is not None:
            sector_values["Cash"] = sector_values.get("Cash", 0.0) + cash
        total = sum(sector_values.values())
        if total <= 0:
            continue
        series.append({
            "date": stamp,
            "value": total,
            "sectors": {label: value / total * 100 for label, value in sector_values.items()},
        })
    enough_history = len(series) >= 2
    return {
        "status": "ok" if enough_history else "INSUFFICIENT DATA",
        "reason": None
        if enough_history
        else "fewer than two common stored dates for the current holdings",
        "series": series,
        "label": "current holdings backcast, not actual returns",
        "formula": (
            "sum(stored close × current quantity); sector weight = sector value ÷ portfolio value"
        ),
        "cash_included": cash is not None,
        "source": "stored daily closes and current local holdings",
        "fix_command": 'python -m niveshdristi portfolio refresh-data --portfolio "<name>"',
    }


def _percentile(values: list[float], quantile: float) -> float:
    ordered = sorted(values)
    position = quantile * (len(ordered) - 1)
    lower = math.floor(position)
    upper = math.ceil(position)
    return ordered[lower] + (ordered[upper] - ordered[lower]) * (position - lower)


def build_goal_fan_chart(
    goal: dict[str, Any],
    annual_volatility_pct: float | None,
    *,
    as_of: date,
    paths: int = 1000,
    seed: int = 42,
) -> dict[str, Any]:
    """Simulate a reproducible band from user assumptions and stored volatility."""
    start = goal.get("linked_value")
    target = goal.get("target_amount")
    assumed_return = goal.get("assumed_return_annual_pct")
    target_date = goal.get("target_date")
    try:
        end = date.fromisoformat(str(target_date)[:10])
    except (TypeError, ValueError):
        end = None
    months = max(0, (end.year - as_of.year) * 12 + end.month - as_of.month) if end else None
    if (
        not isinstance(start, (int, float)) or not math.isfinite(float(start)) or start < 0
        or not isinstance(target, (int, float)) or not math.isfinite(float(target)) or target <= 0
        or not isinstance(assumed_return, (int, float)) or not math.isfinite(float(assumed_return))
        or not isinstance(annual_volatility_pct, (int, float))
        or not math.isfinite(float(annual_volatility_pct)) or annual_volatility_pct < 0
        or months is None
    ):
        return {
            "status": "INSUFFICIENT DATA",
            "reason": (
                "goal target, date, linked value, assumed return, "
                "or historical volatility is missing"
            ),
            "series": [],
            "fix_command": (
                'python -m niveshdristi portfolio refresh-data --portfolio "<name>"; '
                "edit the local goals.json inputs"
            ),
        }
    rng = random.Random(seed)
    monthly_mean = float(assumed_return) / 1200
    monthly_volatility = float(annual_volatility_pct) / 100 / math.sqrt(12)
    contribution = goal.get("monthly_contribution")
    contribution_value = (
        float(contribution)
        if isinstance(contribution, (int, float)) and math.isfinite(float(contribution))
        else 0.0
    )
    simulated = [[float(start)] for _ in range(paths)]
    for _month in range(months):
        for path in simulated:
            monthly_return = max(-1.0, rng.gauss(monthly_mean, monthly_volatility))
            path.append(path[-1] * (1 + monthly_return) + contribution_value)
    series = []
    for month in range(months + 1):
        values = [path[month] for path in simulated]
        series.append({
            "month": month,
            "p10": _percentile(values, 0.10),
            "p50": _percentile(values, 0.50),
            "p90": _percentile(values, 0.90),
            "target": float(target),
        })
    return {
        "status": "ok",
        "series": series,
        "label": (
            "simulation using your assumed return and the portfolio's historical volatility, "
            "not a forecast"
        ),
        "assumptions": {
            "assumed_return_annual_pct": float(assumed_return),
            "historical_volatility_annual_pct": float(annual_volatility_pct),
            "monthly_contribution": goal.get("monthly_contribution") or 0,
            "paths": paths,
            "seed": seed,
            "as_of": as_of.isoformat(),
        },
        "formula": (
            "monthly normal return from assumed annual return and stored annual volatility; "
            "contributions added monthly"
        ),
        "source": "local goals.json assumptions and stored portfolio daily history",
    }


def build_portfolio_radar(
    holdings: list[dict[str, Any]],
    diversification_score: float | None,
    annual_volatility_pct: float | None,
) -> dict[str, Any]:
    """Return explicit 0–100 display axes; missing inputs remain null."""
    valued = [row for row in holdings if isinstance(row.get("quantity"), (int, float))]
    valuations = [
        100 / (1 + float(row[key]))
        for row in valued
        for key in ("trailingPE", "priceToBook")
        if isinstance(row.get(key), (int, float))
        and not isinstance(row.get(key), bool)
        and math.isfinite(float(row[key]))
        and float(row[key]) > 0
    ]
    momentum = [
        float(row["momentum_pct"])
        for row in valued
        if isinstance(row.get("momentum_pct"), (int, float))
        and not isinstance(row.get("momentum_pct"), bool)
        and math.isfinite(float(row["momentum_pct"]))
    ]
    weights = [
        float(row["weight_pct"])
        for row in valued
        if isinstance(row.get("weight_pct"), (int, float))
        and math.isfinite(float(row["weight_pct"]))
    ]
    valid_volatility = (
        annual_volatility_pct
        if isinstance(annual_volatility_pct, (int, float))
        and math.isfinite(float(annual_volatility_pct))
        and annual_volatility_pct >= 0
        else None
    )
    axes = [
        {
            "label": "Diversification",
            "value": diversification_score,
            "formula": "100 × (1 − Σ(weight_fraction²)); clipped to 0–100",
            "source": "stored position weights",
        },
        {
            "label": "Volatility control",
            "value": max(0.0, 100 - min(100.0, float(valid_volatility)))
            if valid_volatility is not None
            else None,
            "formula": "100 − min(100, annual historical volatility percent)",
            "source": "stored portfolio daily history",
        },
        {
            "label": "Valuation proxy",
            "value": sum(valuations) / len(valuations) if valuations else None,
            "formula": "mean(100 ÷ (1 + positive stored P/E or P/B))",
            "source": "stored company fundamentals; unverified",
        },
        {
            "label": "Momentum",
            "value": max(0.0, min(100.0, 50 + sum(momentum) / len(momentum) / 2))
            if momentum
            else None,
            "formula": "clip(50 + mean stored-period return percent ÷ 2, 0–100)",
            "source": "stored daily closes; period varies by available history",
        },
        {
            "label": "Lower concentration",
            "value": max(0.0, 100 - max(weights)) if weights else None,
            "formula": "100 − largest holding weight percent",
            "source": "stored position weights",
        },
    ]
    return {
        "status": "ok" if any(axis["value"] is not None for axis in axes) else "INSUFFICIENT DATA",
        "axes": axes,
    }
