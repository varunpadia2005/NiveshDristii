"""Transparent, display-only calculations for imported local holdings."""

from __future__ import annotations

import json
import math
import os
import tempfile
from datetime import date
from pathlib import Path
from typing import Any

POLICY_DEFAULTS: dict[str, Any] = {
    "max_single_weight_pct": 20.0,
    "trim_overweight_pct": 5.0,
    "add_underweight_pct": 5.0,
    "correlation_alert": 0.80,
    "volatility_alert_annual_pct": 35.0,
    "drawdown_alert_pct": 25.0,
    "ltcg_holding_days": 365,
    "ltcg_tax_rate_pct": None,
    "short_term_tax_rate_pct": None,
    "risk_free_rate_annual_pct": None,
    "asset_class_targets": {},
    "asset_class_thresholds": {},
    "asset_class_drift_tolerance_pct": 5.0,
    "idle_cash_threshold_pct": None,
    "benchmark_weights": {},
    "swap_candidates": {},
    "sell_review_symbols": [],
    "triggers": {},
}

ADVICE_BANNER = (
    "Educational analysis from transparent rules, not registered investment advice. "
    "Past data does not predict returns. Verify before acting."
)


def format_money_value(value: float | int | None) -> str:
    if value is None:
        return "not available"
    from niveshdristi.markets.context import default_profile
    from niveshdristi.services.format import format_money

    profile = default_profile()
    return f"{profile.currency} {format_money(float(value), profile)}"


def policy_path() -> Path:
    from niveshdristi.services.personal_holdings import user_data_dir

    return user_data_dir() / "analysis_policy.json"


def load_policy(path: Path | None = None) -> dict[str, Any]:
    target = path or policy_path()
    try:
        stored = json.loads(target.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        stored = {}
    clean: dict[str, Any] = {}
    if isinstance(stored, dict):
        for key, value in stored.items():
            default = POLICY_DEFAULTS.get(key)
            if isinstance(default, dict) and isinstance(value, dict):
                clean[key] = value
            elif isinstance(default, list) and isinstance(value, list):
                clean[key] = value
            elif isinstance(default, (int, float)) and isinstance(value, (int, float)):
                if math.isfinite(float(value)):
                    clean[key] = value
            elif default is None and (value is None or isinstance(value, (int, float))):
                clean[key] = value
    return {**POLICY_DEFAULTS, **clean}


def save_policy(policy: dict[str, Any], path: Path | None = None) -> Path:
    allowed = set(POLICY_DEFAULTS)
    cleaned = {key: policy[key] for key in allowed if key in policy}
    target = path or policy_path()
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=target.parent,
                                         prefix=target.name + ".", suffix=".tmp",
                                         delete=False) as handle:
            temporary = Path(handle.name)
            json.dump(cleaned, handle, indent=2)
            handle.write("\n")
        os.replace(temporary, target)
    finally:
        if temporary:
            temporary.unlink(missing_ok=True)
    return target


def benchmark_sector_weights(
    store: Path | None = None,
    policy_file: Path | None = None,
    min_coverage: float = 0.60,
    override: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Estimate sector weights from stored market-cap and sector snapshots."""
    from niveshdristi.markets.context import default_profile
    from niveshdristi.services.external_store import external_store_dir

    policy = load_policy(policy_file)
    configured = policy.get("benchmark_weights", {})
    sector_override = override
    if sector_override is None and isinstance(configured, dict):
        sector_override = configured.get("sector")
    if isinstance(sector_override, dict) and sector_override:
        weights = {str(name): float(value) for name, value in sector_override.items()
                   if isinstance(value, (int, float)) and math.isfinite(float(value))
                   and float(value) >= 0}
        if weights and sum(weights.values()) > 0:
            return {"status": "ok", "weights": weights,
                    "coverage": {"covered": None, "total": None, "fraction": None},
                    "label": "user override", "source": "local analysis_policy.json"}

    target = store or external_store_dir()
    profile = default_profile()
    universe_path = target / f"universe_{profile.default_universe}.json"
    fetch_command = (
        "python -m niveshdristi data store-yahoo --universe "
        f"{profile.default_universe}"
    )
    try:
        universe = json.loads(universe_path.read_text(encoding="utf-8"))
        symbols = universe.get("symbols") if isinstance(universe, dict) else None
    except (OSError, ValueError):
        symbols = None
    if not isinstance(symbols, list) or not symbols:
        return {"status": "INSUFFICIENT DATA", "weights": {},
                "coverage": {"covered": 0, "total": 0, "fraction": 0.0},
                "label": "approximation, 0 of 0 stocks covered",
                "hint": f"Fetch the stored universe with: {fetch_command}"}

    caps: dict[str, float] = {}
    covered = 0
    total = len(symbols)
    for symbol in symbols:
        if not isinstance(symbol, str):
            continue
        try:
            facts = json.loads((target / f"{symbol}_fundamentals.json").read_text(
                encoding="utf-8"))
            details = json.loads((target / f"{symbol}_details.json").read_text(
                encoding="utf-8"))
        except (OSError, ValueError):
            continue
        company = details.get("profile") if isinstance(details, dict) else None
        sector = company.get("sector") if isinstance(company, dict) else None
        market_cap = facts.get("marketCap") if isinstance(facts, dict) else None
        if (isinstance(sector, str) and sector.strip()
                and isinstance(market_cap, (int, float))
                and math.isfinite(float(market_cap)) and float(market_cap) > 0):
            caps[sector.strip()] = caps.get(sector.strip(), 0.0) + float(market_cap)
            covered += 1
    fraction = covered / total
    label = f"approximation, {covered} of {total} stocks covered"
    if fraction < min_coverage or not caps:
        return {"status": "INSUFFICIENT DATA", "weights": {},
                "coverage": {"covered": covered, "total": total,
                             "fraction": fraction},
                "label": label,
                "hint": f"Fetch more stored data with: {fetch_command}"}
    cap_total = sum(caps.values())
    return {"status": "ok",
            "weights": {sector: value / cap_total * 100
                        for sector, value in sorted(caps.items())},
            "coverage": {"covered": covered, "total": total,
                         "fraction": fraction},
            "label": label, "source": "stored fundamentals; market-cap approximation"}


def _returns(values: list[float]) -> list[float]:
    return [right / left - 1
            for left, right in zip(values, values[1:], strict=False) if left]


def _risk(values: list[float]) -> dict[str, float | None]:
    returns = _returns(values)
    if len(returns) < 2:
        return {"volatility_annual_pct": None, "max_drawdown_pct": None}
    mean = sum(returns) / len(returns)
    variance = sum((value - mean) ** 2 for value in returns) / (len(returns) - 1)
    peak = values[0]
    drawdown = 0.0
    for value in values:
        peak = max(peak, value)
        if peak:
            drawdown = min(drawdown, value / peak - 1)
    return {"volatility_annual_pct": math.sqrt(variance * 252) * 100,
            "max_drawdown_pct": drawdown * 100}


def _correlation(left: list[float], right: list[float]) -> float | None:
    paired = list(zip(_returns(left), _returns(right), strict=False))
    return _correlation_pairs(paired)


def _correlation_pairs(paired: list[tuple[float, float]]) -> float | None:
    if len(paired) < 3:
        return None
    xs, ys = zip(*paired, strict=True)
    mean_x, mean_y = sum(xs) / len(xs), sum(ys) / len(ys)
    var_x = sum((x - mean_x) ** 2 for x in xs)
    var_y = sum((y - mean_y) ** 2 for y in ys)
    if not var_x or not var_y:
        return None
    return float(
        sum((x - mean_x) * (y - mean_y) for x, y in paired)
        / math.sqrt(var_x * var_y)
    )


def _dated_returns(rows: list[Any]) -> dict[str, float]:
    if rows and isinstance(rows[0], dict):
        dated = [(str(row.get("date")), row.get("close")) for row in rows]
        prices = [(stamp, float(close)) for stamp, close in dated
                  if stamp and isinstance(close, (int, float))]
        return {right_date: right / left - 1
                for (left_date, left), (right_date, right) in zip(
                    prices, prices[1:], strict=False
                )
                if left_date != right_date and left}
    values = [float(value) for value in rows if isinstance(value, (int, float))]
    return {str(index): value for index, value in enumerate(_returns(values))}


def analyze_portfolio(
    holdings: list[dict[str, Any]],
    market: dict[str, dict[str, Any]],
    benchmark_weights: dict[str, dict[str, float]] | None = None,
    policy: dict[str, Any] | None = None,
    benchmark_returns: list[Any] | None = None,
) -> dict[str, Any]:
    """Calculate metrics only where stored inputs support them; no inferred facts."""
    rules = {**POLICY_DEFAULTS, **(policy or {})}
    valued: list[dict[str, Any]] = []
    raw_trigger_rules = rules.get("triggers")
    trigger_rules: dict[str, Any] = (
        raw_trigger_rules if isinstance(raw_trigger_rules, dict) else {}
    )
    for holding in holdings:
        symbol = str(holding.get("symbol") or "")
        details = market.get(symbol, {})
        price = details.get("price")
        quantity = holding.get("quantity")
        value = (float(price) * float(quantity)
                 if isinstance(price, (float, int)) and isinstance(quantity, (float, int))
                 else None)
        configured_trigger = trigger_rules.get(symbol, {})
        configured_trigger = configured_trigger if isinstance(configured_trigger, dict) else {}
        valued.append({**holding, **details, "value": value,
                       "event_trigger": configured_trigger.get("event")
                       or holding.get("event_trigger"),
                       "price_level_trigger": configured_trigger.get("price_level")
                       if configured_trigger.get("price_level") is not None
                       else holding.get("price_level_trigger"),
                       "price_level_direction": configured_trigger.get("direction")
                       or holding.get("price_level_direction", "above")})
    total = sum(row["value"] for row in valued if row["value"] is not None)
    priced = [row for row in valued if row["value"] is not None and total > 0]
    for row in valued:
        row["weight_pct"] = (
            row["value"] / total * 100
            if row["value"] is not None and total else None
        )
        acquired = row.get("purchase_date")
        try:
            age_days = (date.today() - date.fromisoformat(str(acquired)[:10])).days
        except ValueError:
            age_days = None
        row["holding_days"] = age_days
        row["ltcg_period_status"] = (
            "INSUFFICIENT DATA" if age_days is None else
            "long-term threshold met" if age_days >= rules["ltcg_holding_days"] else
            "long-term threshold not met"
        )
        cost = row.get("avg_cost")
        quantity = row.get("quantity")
        row["estimated_gain"] = (
            (float(row["price"]) - float(cost)) * float(quantity)
            if isinstance(row.get("price"), (int, float))
            and isinstance(cost, (int, float)) and isinstance(quantity, (int, float)) else None
        )
        row["estimated_tax"] = (
            max(0.0, row["estimated_gain"]) * float(rules["ltcg_tax_rate_pct"]) / 100
            if row["estimated_gain"] is not None
            and rules.get("ltcg_tax_rate_pct") is not None else None
        )
    weights = [float(row["weight_pct"]) / 100 for row in priced]
    hhi = sum(weight * weight for weight in weights) if weights else None
    diversification = max(0.0, min(100.0, (1 - hhi) * 100)) if hhi is not None else None
    allocation: dict[str, dict[str, float]] = {}
    for dimension in ("sector", "industry", "cap_bucket"):
        group: dict[str, float] = {}
        for row in priced:
            label = row.get(dimension)
            if label:
                group[label] = group.get(label, 0.0) + float(row["weight_pct"])
        allocation[dimension] = group
    benchmark = dict(benchmark_weights) if isinstance(benchmark_weights, dict) else {}
    if not isinstance(benchmark.get("sector"), dict):
        policy_benchmark = rules.get("benchmark_weights")
        sector_override = (policy_benchmark.get("sector")
                           if isinstance(policy_benchmark, dict) else None)
        sector_benchmark = benchmark_sector_weights(override=sector_override)
        if sector_benchmark["status"] == "ok":
            benchmark["sector"] = sector_benchmark["weights"]
    else:
        sector_benchmark = {"status": "ok", "weights": benchmark["sector"],
                            "label": "user supplied benchmark weights"}
    symbol_targets = benchmark.get("symbol")
    if not isinstance(symbol_targets, dict):
        symbol_targets = {}
    deltas = {dimension: {label: weight - benchmark[dimension][label]
                          for label, weight in allocation[dimension].items()
                          if isinstance(benchmark.get(dimension), dict)
                          and isinstance(benchmark[dimension].get(label), (int, float))}
              for dimension in allocation}
    actions = []
    swap_rules = rules.get("swap_candidates")
    sell_review_symbols = rules.get("sell_review_symbols")
    for row in valued:
        target = symbol_targets.get(str(row.get("symbol")))
        weight = row.get("weight_pct")
        if weight is None:
            action, reason = "INSUFFICIENT DATA", "current price unavailable"
        elif isinstance(sell_review_symbols, list) and row.get("symbol") in sell_review_symbols:
            action, reason = "SELL-REVIEW", "user-supplied thesis review flag requires human review"
        elif isinstance(swap_rules, dict) and swap_rules.get(row.get("symbol")):
            action, reason = "SWAP", "user-curated candidate list; compare costs and policy"
        elif weight > rules["max_single_weight_pct"]:
            action, reason = (
                "TRIM",
                f"weight exceeds {rules['max_single_weight_pct']}% concentration threshold",
            )
        elif isinstance(target, (int, float)) and weight - target > rules["trim_overweight_pct"]:
            action, reason = (
                "TRIM",
                f"weight exceeds benchmark by more than {rules['trim_overweight_pct']} pp",
            )
        elif isinstance(target, (int, float)) and target - weight > rules["add_underweight_pct"]:
            action, reason = (
                "ADD",
                f"weight is below benchmark by more than {rules['add_underweight_pct']} pp",
            )
        else:
            action, reason = "HOLD", "no configured weight trigger"
        actions.append({"symbol": row.get("symbol"), "action": action, "reason": reason})
    returns_map = {row.get("symbol"): _risk(row.get("prices", [])) for row in valued
                   if isinstance(row.get("prices"), list)}
    corr_pairs = []
    for index, left in enumerate(valued):
        for right in valued[index + 1:]:
            if isinstance(left.get("prices"), list) and isinstance(right.get("prices"), list):
                left_returns = _dated_returns(left.get("price_rows", left["prices"]))
                right_returns = _dated_returns(right.get("price_rows", right["prices"]))
                paired_dates = sorted(set(left_returns) & set(right_returns))
                corr = _correlation_pairs([(left_returns[key], right_returns[key])
                                           for key in paired_dates])
                if corr is not None:
                    corr_pairs.append({"left": left.get("symbol"), "right": right.get("symbol"),
                                       "correlation": corr,
                                       "alert": corr >= rules["correlation_alert"]})
    current_weights = {str(row.get("symbol")): float(row.get("weight_pct") or 0)
                       for row in valued}
    swap_candidates = []
    configured_swaps = rules.get("swap_candidates", {})
    if isinstance(configured_swaps, dict):
        for source, candidates in configured_swaps.items():
            if isinstance(candidates, list):
                ranked: list[dict[str, Any]] = [
                    {"symbol": str(candidate),
                     "visible_weight_score": 100 - current_weights.get(str(candidate), 0),
                     "score_rule": "100 − current portfolio weight percentage"}
                    for candidate in candidates
                ]
                ranked.sort(
                    key=lambda row: float(row["visible_weight_score"]), reverse=True
                )
                swap_candidates.append({"source": source, "candidates": ranked})
    what_if = []
    for row in valued:
        target_weight = symbol_targets.get(str(row.get("symbol")))
        price = row.get("price")
        if (not isinstance(target_weight, (float, int))
                or not isinstance(price, (float, int)) or not price):
            what_if.append({"symbol": row.get("symbol"), "status": "INSUFFICIENT DATA"})
            continue
        target_value = total * float(target_weight) / 100
        what_if.append({"symbol": row.get("symbol"), "current_weight_pct": row.get("weight_pct"),
                        "target_weight_pct": target_weight, "current_value": row.get("value"),
                        "target_value": target_value,
                        "indicative_quantity_delta": target_value / price - float(row["quantity"]),
                        "status": "what-if only; excludes lots, costs, taxes and execution"})
    result = {"total_value": total if priced else None, "holdings": valued,
              "allocation": allocation, "benchmark_deltas_pp": deltas,
              "top1_weight_pct": max((row["weight_pct"] for row in priced), default=None),
              "top5_weight_pct": (sum(sorted(
                  (row["weight_pct"] for row in priced), reverse=True
              )[:5]) if priced else None),
              "hhi": hhi, "diversification_score": diversification,
              "diversification_formula": "100 × (1 − Σ(weight_fraction²)); clipped to 0–100",
              "risk_by_holding": returns_map, "actions": actions, "policy": rules,
              "correlation_pairs": corr_pairs, "swap_candidates": swap_candidates,
              "what_if_rebalance": what_if,
              "benchmark_sector": sector_benchmark,
              "benchmark_beta": None,
              "benchmark_beta_status": "INSUFFICIENT DATA"}
    if benchmark_returns:
        betas = []
        benchmark_map = _dated_returns(benchmark_returns)
        for row in valued:
            own_map = _dated_returns(row.get("price_rows", row.get("prices", [])))
            paired_keys = sorted(set(own_map) & set(benchmark_map))
            paired = [(own_map[key], benchmark_map[key]) for key in paired_keys]
            if len(paired) > 2:
                xs, ys = zip(*paired, strict=True)
                mean_x, mean_y = sum(xs) / len(xs), sum(ys) / len(ys)
                variance_y = sum((y - mean_y) ** 2 for y in ys) / (len(ys) - 1)
                if variance_y:
                    covariance = sum((x - mean_x) * (y - mean_y) for x, y in paired) / (
                        len(paired) - 1
                    )
                    betas.append((float(row.get("weight_pct") or 0), covariance / variance_y))
        if betas and sum(weight for weight, _ in betas):
            result["benchmark_beta"] = sum(weight * beta for weight, beta in betas) / sum(
                weight for weight, _ in betas
            )
            result["benchmark_beta_status"] = "calculated from overlapping stored returns"
    return {**result, "banner": ADVICE_BANNER,
            "tax_note": "Tax estimate requires user-supplied current rates; verify current rates.",
            "tax_rate_pct": rules.get("ltcg_tax_rate_pct"),
            "tax_estimate_label": "estimate only — verify current rates",
            "tax_status": "INSUFFICIENT DATA" if rules.get("ltcg_tax_rate_pct") is None else
            "estimate requires acquisition date, cost basis and sale assumptions; "
            "verify current rates",
            "triggers": [{"symbol": row.get("symbol"), "event": row.get("event_trigger"),
                          "price_level": row.get("price_level_trigger"),
                          "current_price": row.get("price"),
                          "crossed": (
                              row.get("price") >= row["price_level_trigger"]
                              if row.get("price_level_direction") == "above"
                              and isinstance(row.get("price"), (int, float))
                              and isinstance(row.get("price_level_trigger"), (int, float))
                              else row.get("price") <= row["price_level_trigger"]
                              if row.get("price_level_direction") == "below"
                              and isinstance(row.get("price"), (int, float))
                              and isinstance(row.get("price_level_trigger"), (int, float))
                              else None
                          ),
                          "direction": row.get("price_level_direction"),
                          "status": "user-defined trigger; not a prediction"}
                         for row in valued if row.get("event_trigger") or
                         row.get("price_level_trigger") is not None],
            "as_of": date.today().isoformat()}
