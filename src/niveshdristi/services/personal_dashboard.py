"""Read-only local portfolio dashboard assembly."""

from __future__ import annotations

import json
import math
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

from niveshdristi.services.personal_analytics import analyze_portfolio, load_policy
from niveshdristi.services.personal_holdings import list_portfolios, user_data_dir

ASSET_CLASSES = ("Large cap", "Mid cap", "Small cap", "Debt and Liquid", "Gold", "Global", "Cash")
SOURCE = "Yahoo Finance via yfinance, unverified, possibly delayed"
FIX_FETCH = 'python -m niveshdristi portfolio refresh-data --portfolio "<name>"'


def _object(path: Path) -> dict[str, Any]:
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return value if isinstance(value, dict) else {}


def _number(value: Any) -> float | None:
    return (
        float(value)
        if isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)
        else None
    )


def _date(value: Any) -> date | None:
    if not isinstance(value, str):
        return None
    try:
        return date.fromisoformat(value[:10])
    except ValueError:
        return None


def _history(stock: dict[str, Any] | None) -> list[dict[str, Any]]:
    if not stock:
        return []
    rows = stock.get("history", {}).get("bars", [])
    return [
        row
        for row in rows
        if isinstance(row, dict)
        and isinstance(row.get("date"), str)
        and _number(row.get("close")) is not None
    ]


def _dividends(
    stock: dict[str, Any] | None, quantity: float, today: date
) -> tuple[float | None, dict[int, float], str | None, list[dict[str, Any]]]:
    if not stock:
        return None, {}, None, []
    events = (stock.get("details") or {}).get("events") or {}
    columns, rows, stamps = events.get("columns"), events.get("data"), events.get("index")
    if not isinstance(columns, list) or not isinstance(rows, list) or not isinstance(stamps, list):
        return None, {}, None, []
    index = next(
        (
            i
            for i, key in enumerate(columns)
            if isinstance(key, str) and "dividend" in key.casefold()
        ),
        None,
    )
    if index is None:
        return None, {}, None, []
    annual = 0.0
    monthly: dict[int, float] = {}
    next_date: date | None = None
    daily: list[dict[str, Any]] = []
    cutoff = today - timedelta(days=365)
    for stamp, row in zip(stamps, rows, strict=False):
        if not isinstance(row, list) or index >= len(row):
            continue
        event_date = _date(str(stamp))
        amount = _number(row[index])
        if event_date is None or amount is None or amount <= 0:
            continue
        if cutoff <= event_date <= today:
            annual += amount * quantity
            monthly[event_date.month] = monthly.get(event_date.month, 0.0) + amount * quantity
            daily.append({"date": event_date.isoformat(), "amount": amount * quantity})
        elif event_date > today and (next_date is None or event_date < next_date):
            next_date = event_date
    return (
        annual if annual else None,
        monthly,
        next_date.isoformat() if next_date else None,
        daily,
    )


def _return_map(rows: list[dict[str, Any]]) -> dict[str, float]:
    prices = [
        (str(row["date"]), float(row["close"]))
        for row in rows
        if _number(row.get("close")) is not None
    ]
    return {
        right_date: right / left - 1
        for (_, left), (right_date, right) in zip(prices, prices[1:], strict=False)
        if left
    }


def _beta(left: dict[str, float], right: dict[str, float]) -> float | None:
    keys = sorted(set(left) & set(right))
    if len(keys) < 3:
        return None
    xs, ys = [left[key] for key in keys], [right[key] for key in keys]
    mx, my = sum(xs) / len(xs), sum(ys) / len(ys)
    variance = sum((value - my) ** 2 for value in ys) / (len(ys) - 1)
    if not variance:
        return None
    covariance = sum((x - mx) * (y - my) for x, y in zip(xs, ys, strict=True)) / (len(xs) - 1)
    return covariance / variance


def _classify(
    symbol: str,
    facts: dict[str, Any],
    details: dict[str, Any],
    mapping: dict[str, Any],
    policy: dict[str, Any],
) -> tuple[str | None, str]:
    configured = mapping.get(symbol)
    if isinstance(configured, str) and configured in ASSET_CLASSES:
        return configured, "local symbol mapping"
    profile = details.get("profile") or {}
    quote_type = profile.get("quoteType")
    if quote_type == "CASH":
        return "Cash", "stored quote type"
    thresholds = policy.get("asset_class_thresholds")
    cap = _number(facts.get("marketCap"))
    if quote_type == "EQUITY" and cap is not None and isinstance(thresholds, dict):
        large = _number(thresholds.get("large_cap_min"))
        mid = _number(thresholds.get("mid_cap_min"))
        if large is not None and mid is not None and large >= mid > 0:
            return (
                "Large cap" if cap >= large else "Mid cap" if cap >= mid else "Small cap"
            ), "stored quote type and user policy thresholds"
    return None, "not mapped; add symbol to asset_class_mapping.json"


def _series(
    rows_by_symbol: dict[str, list[dict[str, Any]]],
    quantities: dict[str, float],
    benchmark: list[dict[str, Any]],
    required_symbols: set[str],
) -> dict[str, Any]:
    if (
        not rows_by_symbol
        or required_symbols - set(rows_by_symbol)
        or any(not rows for rows in rows_by_symbol.values())
    ):
        return {
            "daily": [],
            "benchmark": [],
            "label": "INSUFFICIENT DATA",
            "reason": "stored daily history is missing for one or more holdings",
        }
    maps = {
        symbol: {row["date"]: float(row["close"]) for row in rows}
        for symbol, rows in rows_by_symbol.items()
    }
    dates = sorted(set.intersection(*(set(value) for value in maps.values())))
    index = {row["date"]: float(row["close"]) for row in benchmark}
    dates = [stamp for stamp in dates if stamp in index]
    if len(dates) < 2:
        return {
            "daily": [],
            "benchmark": [],
            "label": "INSUFFICIENT DATA",
            "reason": "fewer than two common stored sessions",
        }
    start = dates[0]
    start_value = sum(maps[symbol][start] * quantities[symbol] for symbol in maps)
    start_index = index[start]
    if not start_value or not start_index:
        return {
            "daily": [],
            "benchmark": [],
            "label": "INSUFFICIENT DATA",
            "reason": "the common starting value is zero or missing",
        }
    return {
        "daily": [
            {
                "date": stamp,
                "value": sum(maps[symbol][stamp] * quantities[symbol] for symbol in maps)
                / start_value
                * 100,
            }
            for stamp in dates
        ],
        "benchmark": [
            {"date": stamp, "value": index[stamp] / start_index * 100} for stamp in dates
        ],
        "label": "current holdings backcast, not actual returns",
        "basis": "stored daily closes; current quantities held constant; cash excluded",
    }


def _intraday_series(
    symbols: set[str],
    quantities: dict[str, float],
    benchmark_symbol_value: str,
    store: Path,
) -> dict[str, Any]:
    def rows_for(symbol: str) -> list[dict[str, Any]]:
        try:
            cached = json.loads((store / f"{symbol}_1m.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return []
        rows = cached.get("bars", []) if isinstance(cached, dict) else []
        return [
            row
            for row in rows
            if isinstance(row, dict)
            and isinstance(row.get("timestamp"), str)
            and _number(row.get("close")) is not None
        ]

    symbols_rows = {symbol: rows_for(symbol) for symbol in symbols}
    benchmark_rows = rows_for(benchmark_symbol_value)
    if not symbols_rows or any(not rows for rows in symbols_rows.values()) or not benchmark_rows:
        return {
            "series": [],
            "label": "INSUFFICIENT DATA",
            "reason": "stored 1-minute bars are missing for holdings or benchmark",
        }
    price_maps = {
        symbol: {row["timestamp"]: float(row["close"]) for row in rows}
        for symbol, rows in symbols_rows.items()
    }
    benchmark_map = {row["timestamp"]: float(row["close"]) for row in benchmark_rows}
    times = sorted(
        set.intersection(*(set(values) for values in price_maps.values())) & set(benchmark_map)
    )
    if len(times) < 2:
        return {
            "series": [],
            "label": "INSUFFICIENT DATA",
            "reason": "fewer than two common stored intraday bars",
        }
    start = times[0]
    start_value = sum(price_maps[symbol][start] * quantities[symbol] for symbol in price_maps)
    benchmark_start = benchmark_map[start]
    if not start_value or not benchmark_start:
        return {
            "series": [],
            "label": "INSUFFICIENT DATA",
            "reason": "common intraday starting value is zero or missing",
        }
    return {
        "series": [
            {
                "timestamp": stamp,
                "portfolio": sum(
                    price_maps[symbol][stamp] * quantities[symbol] for symbol in price_maps
                )
                / start_value
                * 100,
                "benchmark": benchmark_map[stamp] / benchmark_start * 100,
            }
            for stamp in times
        ],
        "label": "stored 1-minute backcast; current quantities held constant",
        "source": SOURCE,
    }


def _risk(series: dict[str, Any], policy: dict[str, Any]) -> dict[str, Any]:
    daily = series.get("daily", [])
    bench = series.get("benchmark", [])
    if len(daily) < 4 or len(bench) < 4:
        return {
            "volatility_annual_pct": None,
            "sharpe": None,
            "beta": None,
            "drawdown_pct": None,
            "status": "INSUFFICIENT DATA: need at least four common stored prices",
        }
    returns = [
        right["value"] / left["value"] - 1
        for left, right in zip(daily, daily[1:], strict=False)
        if left["value"]
    ]
    bench_returns = {
        right["date"]: right["value"] / left["value"] - 1
        for left, right in zip(bench, bench[1:], strict=False)
        if left["value"]
    }
    portfolio_returns = {
        right["date"]: right["value"] / left["value"] - 1
        for left, right in zip(daily, daily[1:], strict=False)
        if left["value"]
    }
    common = sorted(set(bench_returns) & set(portfolio_returns))
    if len(returns) < 3:
        return {
            "volatility_annual_pct": None,
            "sharpe": None,
            "beta": None,
            "drawdown_pct": None,
            "status": "INSUFFICIENT DATA: need at least four common stored prices",
        }
    mean = sum(returns) / len(returns)
    variance = sum((value - mean) ** 2 for value in returns) / (len(returns) - 1)
    annual_vol = math.sqrt(variance * 252)
    risk_free = _number(policy.get("risk_free_rate_annual_pct"))
    sharpe = (
        (mean * 252 - risk_free / 100) / annual_vol
        if risk_free is not None and annual_vol
        else None
    )
    beta = _beta(portfolio_returns, bench_returns) if common else None
    peak, drawdown = daily[0]["value"], 0.0
    for point in daily:
        peak = max(peak, point["value"])
        if peak:
            drawdown = min(drawdown, point["value"] / peak - 1)
    return {
        "volatility_annual_pct": annual_vol * 100,
        "sharpe": sharpe,
        "beta": beta,
        "drawdown_pct": drawdown * 100,
        "risk_free_rate_annual_pct": risk_free,
        "sharpe_status": (
            "calculated with user policy risk-free rate"
            if risk_free is not None
            else "n/a: set risk_free_rate_annual_pct in policy"
        ),
        "status": "calculated from common stored daily returns",
    }


def build_dashboard(
    portfolio_name: str | None = None,
    *,
    user_dir: Path | None = None,
    store: Path | None = None,
    now: datetime | None = None,
    custom_shock_pct: float | None = None,
) -> dict[str, Any]:
    """Assemble local user data and stored market data; never mutates files."""
    from niveshdristi.services.external_store import (
        external_store_dir,
        read_external_stock,
        read_feed_status,
        read_live_snapshot,
    )
    from niveshdristi.services.labels import benchmark_symbol, market_labels

    root = user_dir or user_data_dir()
    target = store or external_store_dir()
    instant = now or datetime.now(UTC)
    today = instant.date()
    portfolios = list_portfolios(root)
    names = [str(item.get("portfolio", "Portfolio")) for item in portfolios]
    selected = next((item for item in portfolios if item.get("portfolio") == portfolio_name), None)
    if portfolio_name and selected is None:
        return {
            "status": "not_found",
            "portfolios": names,
            "reason": "local portfolio is unavailable",
            "fix_command": 'python -m niveshdristi portfolio import "<path-to-your-holdings.csv>"',
        }
    selected = selected or (portfolios[0] if portfolios else None)
    local_settings = _object(root / "settings.json")
    display_name = local_settings.get("display_name")
    if not isinstance(display_name, str) or not display_name.strip():
        display_name = "Investor"
    display_name = display_name.strip()[:50]
    policy = load_policy(root / "analysis_policy.json")
    class_mapping = _object(root / "asset_class_mapping.json")
    manual_file = _object(root / "manual_prices.json")
    manual_prices = manual_file.get("prices", manual_file)
    if not isinstance(manual_prices, dict):
        manual_prices = {}
    goals_file = _object(root / "goals.json")
    goals_config = goals_file.get("goals", [])
    holdings = selected.get("holdings", []) if selected else []
    holdings = [row for row in holdings if isinstance(row, dict)]
    symbols = [str(row.get("symbol", "")) for row in holdings if row.get("symbol")]
    snapshot = read_live_snapshot(symbols, target)
    live_quotes = {
        str(row.get("symbol")): row for row in snapshot.get("quotes", []) if isinstance(row, dict)
    }
    rows: list[dict[str, Any]] = []
    prices_by_symbol: dict[str, list[dict[str, Any]]] = {}
    quantities: dict[str, float] = {}
    market: dict[str, dict[str, Any]] = {}
    dividends_total = 0.0
    dividend_known = False
    dividend_months: dict[int, float] = {}
    dividend_days: dict[str, float] = {}
    next_payouts: list[dict[str, Any]] = []
    for holding in holdings:
        symbol = str(holding.get("symbol", ""))
        quantity = _number(holding.get("quantity"))
        if not symbol or quantity is None:
            continue
        stock = read_external_stock(symbol, target)
        if stock is None:
            from niveshdristi.services.personal_holdings import external_store_symbol

            base_symbol = external_store_symbol(symbol)
            stock = read_external_stock(base_symbol, target)
        bars = _history(stock)
        facts = (stock or {}).get("fundamentals") or {}
        details = (stock or {}).get("details") or {}
        profile = details.get("profile") or {}
        quote = live_quotes.get(symbol) or live_quotes.get(symbol.rsplit(".", 1)[0])
        manual = manual_prices.get(symbol)
        manual_date = _date(manual.get("as_of")) if isinstance(manual, dict) else None
        manual_as_of = manual.get("as_of") if isinstance(manual, dict) else None
        price: float | None = None
        price_source, freshness, manual_age = "not available", "DELAYED", None
        if (
            isinstance(manual, dict)
            and _number(manual.get("price")) is not None
            and manual_date is not None
            and manual_date <= today
        ):
            price = _number(manual.get("price"))
            price_source, freshness = "manual user price", "MANUAL"
            manual_age = (today - manual_date).days
        elif (
            isinstance(quote, dict)
            and not quote.get("stale")
            and _number(quote.get("last")) is not None
        ):
            price = _number(quote.get("last"))
            price_source = str(quote.get("source") or SOURCE)
            freshness = "DELAYED" if "DELAYED" in str(quote.get("freshness_label", "")) else "LIVE"
        elif bars:
            price = _number(bars[-1].get("close"))
            price_source = SOURCE if price is not None else "not available"
        value = price * quantity if price is not None else None
        cost = _number(holding.get("avg_cost"))
        cost_value = cost * quantity if cost is not None else None
        prior_close = _number(bars[-2].get("close")) if len(bars) > 1 else None
        daily_change = (
            (price - prior_close) * quantity
            if price is not None and prior_close is not None
            else None
        )
        asset_class, class_reason = _classify(symbol, facts, details, class_mapping, policy)
        dividend, month_values, next_date, day_values = _dividends(stock, quantity, today)
        if dividend is not None:
            dividend_known = True
            dividends_total += dividend
            for month, amount in month_values.items():
                dividend_months[month] = dividend_months.get(month, 0.0) + amount
        if next_date:
            next_payouts.append(
                {"symbol": symbol, "date": next_date, "source": "stored corporate-action date"}
            )
        for item in day_values:
            day = str(item["date"])
            dividend_days[day] = dividend_days.get(day, 0.0) + float(item["amount"])
        row = {
            "symbol": symbol,
            "name": profile.get("longName"),
            "quantity": quantity,
            "avg_cost": cost,
            "price": price,
            "sparkline": [float(bar["close"]) for bar in bars[-30:]],
            "value": value,
            "cost_value": cost_value,
            "gain": value - cost_value if value is not None and cost_value is not None else None,
            "gain_pct": (
                (value / cost_value - 1) * 100 if value is not None and cost_value else None
            ),
            "daily_change": daily_change,
            "asset_class": asset_class,
            "asset_class_reason": class_reason,
            "sector": profile.get("sector"),
            "trailingPE": _number(facts.get("trailingPE")),
            "priceToBook": _number(facts.get("priceToBook")),
            "momentum_pct": (
                (float(bars[-1]["close"]) / float(bars[0]["close"]) - 1) * 100
                if len(bars) > 1 and (_number(bars[0].get("close")) or 0) > 0
                else None
            ),
            "price_source": price_source,
            "freshness": freshness,
            "manual_price_age_days": manual_age,
            "as_of": manual_as_of
            if freshness == "MANUAL"
            else (
                quote.get("exchange_timestamp")
                if isinstance(quote, dict)
                else bars[-1].get("date")
                if bars
                else None
            ),
            "dividend_12m": dividend,
            "dividend_status": "estimate from last 12 months, not guaranteed"
            if dividend is not None
            else "n/a: stored dividend history unavailable",
            "source": SOURCE if stock else "not available",
            "fix_command": FIX_FETCH,
        }
        rows.append(row)
        quantities[symbol] = quantities.get(symbol, 0.0) + quantity
        if bars:
            prices_by_symbol[symbol] = bars
        market[symbol] = {
            "price": price,
            "prices": [bar["close"] for bar in bars],
            "price_rows": bars,
            "sector": profile.get("sector"),
            "industry": profile.get("industry"),
            "cap_bucket": None,
            "fetched_at": facts.get("fetched_at"),
        }
    cash = _number(local_settings.get("cash_balance"))
    if cash is not None:
        rows.append(
            {
                "symbol": "CASH",
                "name": "Cash balance",
                "quantity": None,
                "avg_cost": None,
                "price": None,
                "value": cash,
                "cost_value": cash,
                "gain": 0.0,
                "gain_pct": 0.0,
                "daily_change": None,
                "asset_class": "Cash",
                "asset_class_reason": "local settings",
                "sector": None,
                "price_source": "local settings",
                "freshness": "MANUAL",
                "manual_price_age_days": None,
                "as_of": None,
                "dividend_12m": None,
                "source": "local settings",
            }
        )
    known_value = sum(row["value"] for row in rows if isinstance(row.get("value"), (int, float)))
    holding_rows = [row for row in rows if row.get("quantity") is not None]
    holdings_complete = all(isinstance(row.get("value"), (int, float)) for row in holding_rows)
    total_value_complete = bool(selected) and holdings_complete and cash is not None
    total_value = known_value if total_value_complete else None
    total_cost = sum(
        row["cost_value"] for row in holding_rows if isinstance(row.get("cost_value"), (int, float))
    )
    cost_complete = (
        bool(holding_rows)
        and holdings_complete
        and all(isinstance(row.get("cost_value"), (int, float)) for row in holding_rows)
    )
    for row in rows:
        row["weight_pct"] = (
            row["value"] / total_value * 100
            if isinstance(row.get("value"), (int, float)) and total_value
            else None
        )
    profile_symbols = benchmark_symbol()
    benchmark_stock = read_external_stock(profile_symbols, target)
    benchmark_rows = _history(benchmark_stock)
    series = _series(prices_by_symbol, quantities, benchmark_rows, set(quantities))
    series["intraday_1d"] = _intraday_series(set(quantities), quantities, profile_symbols, target)
    series["events"] = next_payouts
    risk = _risk(series, policy)
    benchmark_returns = _return_map(benchmark_rows)
    for row in rows:
        stock_returns = _return_map(prices_by_symbol.get(row["symbol"], []))
        row["beta"] = _beta(stock_returns, benchmark_returns)
    analysis_market = dict(market)
    analysis = analyze_portfolio(
        holdings,
        analysis_market,
        benchmark_weights=policy.get("benchmark_weights"),
        policy=policy,
        benchmark_returns=benchmark_rows,
    )
    class_targets = policy.get("asset_class_targets")
    class_targets = class_targets if isinstance(class_targets, dict) else {}
    class_values: dict[str, float] = {}
    for row in rows:
        label = row.get("asset_class")
        if label in ASSET_CLASSES and isinstance(row.get("value"), (int, float)):
            class_values[label] = class_values.get(label, 0.0) + float(row["value"])
    class_rows = [
        {
            "label": label,
            "actual": class_values.get(label, 0.0) / total_value * 100 if total_value else None,
            "target": _number(class_targets.get(label)),
        }
        for label in ASSET_CLASSES
    ]
    for item in class_rows:
        actual, target_weight = _number(item.get("actual")), _number(item.get("target"))
        item["drift_pp"] = (
            actual - target_weight if actual is not None and target_weight is not None else None
        )
    largest_drift = max(
        (row for row in class_rows if row["drift_pp"] is not None),
        key=lambda row: abs(_number(row["drift_pp"]) or 0.0),
        default=None,
    )
    goals = []
    if isinstance(goals_config, list):
        for goal in goals_config:
            if not isinstance(goal, dict):
                continue
            target_amount = _number(goal.get("target_amount"))
            share_pct = _number(goal.get("share_pct"))
            linked_value = _number(goal.get("linked_value"))
            if linked_value is None and share_pct is not None and total_value is not None:
                linked_value = total_value * share_pct / 100
            progress = (
                linked_value / target_amount if linked_value is not None and target_amount else None
            )
            target_date = _date(goal.get("target_date"))
            months = (
                max(0, (target_date.year - today.year) * 12 + target_date.month - today.month)
                if target_date
                else None
            )
            rate = _number(goal.get("assumed_return_annual_pct"))
            contribution = _number(goal.get("monthly_contribution")) or 0.0
            projected = None
            if linked_value is not None and months is not None and rate is not None:
                monthly_rate = rate / 1200
                projected = linked_value * (1 + monthly_rate) ** months + contribution * (
                    ((1 + monthly_rate) ** months - 1) / monthly_rate if monthly_rate else months
                )
            goals.append(
                {
                    "name": goal.get("name") or "Unnamed goal",
                    "target_amount": target_amount,
                    "target_date": goal.get("target_date"),
                    "linked_value": linked_value,
                    "progress_pct": progress * 100 if progress is not None else None,
                    "assumed_return_annual_pct": rate,
                    "monthly_contribution": contribution,
                    "projected_value": projected,
                    "status": (
                        "on track by stated assumption"
                        if projected is not None
                        and target_amount is not None
                        and projected >= target_amount
                        else "behind stated assumption"
                        if projected is not None and target_amount is not None
                        else "INSUFFICIENT DATA"
                    ),
                    "formula": (
                        "linked value compounded monthly at assumed return "
                        "plus monthly contributions"
                    ),
                }
            )
    from niveshdristi.services.personal_features import (
        build_goal_fan_chart,
        build_time_machine,
    )

    for goal in goals:
        goal["fan_chart"] = build_goal_fan_chart(
            goal, risk.get("volatility_annual_pct"), as_of=today
        )
    time_machine = build_time_machine(
        prices_by_symbol,
        quantities,
        {symbol: facts.get("sector") for symbol, facts in market.items()},
        cash,
    )
    tax_rows = []
    short_rate = _number(policy.get("short_term_tax_rate_pct"))
    long_rate = _number(policy.get("ltcg_tax_rate_pct"))
    holding_period = int(policy.get("ltcg_holding_days", 365))
    for row in rows:
        if row.get("quantity") is None:
            continue
        acquired = _date(
            next(
                (h.get("purchase_date") for h in holdings if h.get("symbol") == row["symbol"]), None
            )
        )
        age = (today - acquired).days if acquired else None
        is_long = age is not None and age >= holding_period
        rate = long_rate if is_long else short_rate
        gain = row.get("gain")
        tax_rows.append(
            {
                "symbol": row["symbol"],
                "holding_days": age,
                "term": "long-term" if is_long else "short-term" if age is not None else "n/a",
                "gain": gain,
                "candidate_loss": gain < 0 if isinstance(gain, (int, float)) else None,
                "estimated_tax_effect": max(0.0, gain) * rate / 100
                if isinstance(gain, (int, float)) and rate is not None
                else None,
                "status": "verify current rates, not tax advice"
                if rate is not None and age is not None
                else "n/a, import dates and configure rates",
            }
        )
    insights = []
    for action in analysis.get("actions", []):
        if action.get("action") != "HOLD":
            insights.append(
                {
                    "severity": "warning",
                    "title": str(action.get("action")),
                    "reason": action.get("reason"),
                    "rule_id": "personal_analytics.action",
                    "inputs": {"symbol": action.get("symbol"), "policy": policy},
                    "action": "Review",
                }
            )
    for trigger in analysis.get("triggers", []):
        if trigger.get("crossed") is True:
            insights.append(
                {
                    "severity": "warning",
                    "title": "User trigger crossed",
                    "reason": "Configured price level reached.",
                    "rule_id": "personal_analytics.user_trigger",
                    "inputs": trigger,
                    "action": "Review",
                }
            )
    for event in next_payouts:
        insights.append(
            {
                "severity": "info",
                "title": "Stored payout date",
                "reason": f"Stored date: {event['date']}",
                "rule_id": "stored_dividend_date",
                "inputs": event,
                "action": "View plan",
            }
        )
    allocation: dict[str, dict[str, float]] = analysis.get("allocation", {})
    sector_allocations = allocation.get("sector", {})
    sector_targets = (
        policy.get("benchmark_weights", {}).get("sector", {})
        if isinstance(policy.get("benchmark_weights"), dict)
        else {}
    )
    if isinstance(sector_targets, dict):
        for sector, actual in sector_allocations.items():
            target_weight = _number(sector_targets.get(sector))
            tolerance = _number(policy.get("trim_overweight_pct")) or 5.0
            if target_weight is not None and actual - target_weight > tolerance:
                insights.append(
                    {
                        "severity": "warning",
                        "title": f"{sector} above target",
                        "reason": (
                            f"Actual {actual:.1f}% exceeds target "
                            f"{target_weight:.1f}% by more than {tolerance:.1f} pp."
                        ),
                        "rule_id": "sector_overweight",
                        "inputs": {
                            "actual_pct": actual,
                            "target_pct": target_weight,
                            "threshold_pp": tolerance,
                        },
                        "action": "View plan",
                    }
                )
    sector_rows = []
    for sector, actual in sorted(sector_allocations.items()):
        target_weight = (
            _number(sector_targets.get(sector))
            if isinstance(sector_targets, dict)
            else None
        )
        sector_rows.append({
            "label": sector,
            "actual": actual,
            "target": target_weight,
            "drift_pp": actual - target_weight if target_weight is not None else None,
        })
    idle_threshold = _number(policy.get("idle_cash_threshold_pct"))
    cash_row = next((row for row in rows if row.get("asset_class") == "Cash"), None)
    if (
        cash_row
        and cash_row.get("weight_pct") is not None
        and idle_threshold is not None
        and cash_row["weight_pct"] >= idle_threshold
    ):
        insights.append(
            {
                "severity": "info",
                "title": "Cash balance review",
                "reason": f"Cash weight is {cash_row['weight_pct']:.1f}%.",
                "rule_id": "idle_cash_weight",
                "inputs": {
                    "cash_weight_pct": cash_row["weight_pct"],
                    "threshold_pct": idle_threshold,
                },
                "action": "View plan",
            }
        )
    stress_scenarios = []
    for label, shock, shock_sector in (
        ("Benchmark -10%", -10.0, None),
        ("Benchmark -20%", -20.0, None),
    ):
        stress_scenarios.append(_stress_result(label, shock, shock_sector, rows))
    sector_names = sorted({str(row["sector"]) for row in rows if row.get("sector")})
    stress_scenarios.extend(
        _stress_result(f"{sector} -15%", -15.0, sector, rows) for sector in sector_names
    )
    if not sector_names:
        stress_scenarios.append(
            {
                "name": "Sector -15%",
                "shock_pct": -15.0,
                "impact": None,
                "holdings": [],
                "status": "INSUFFICIENT DATA: sector mapping unavailable",
            }
        )
    if (
        custom_shock_pct is not None
        and math.isfinite(custom_shock_pct)
        and abs(custom_shock_pct) <= 100
    ):
        stress_scenarios.append(_stress_result("Custom scenario", custom_shock_pct, None, rows))
    feed = read_feed_status(target)
    imported_at = selected.get("imported_at") if selected else None
    import_time = None
    if isinstance(imported_at, str):
        try:
            parsed_import = datetime.fromisoformat(imported_at)
            import_time = parsed_import.isoformat()
        except ValueError:
            pass
    import_age_s = None
    if isinstance(imported_at, str):
        try:
            import_age_s = max(
                0, int((instant - datetime.fromisoformat(imported_at)).total_seconds())
            )
        except (ValueError, TypeError):
            pass
    source_file = selected.get("source_name") if selected else None
    if not isinstance(source_file, str):
        source_file = None
    row_count = len(holdings)
    rebalance_rows = []
    for row in class_rows:
        actual = _number(row.get("actual"))
        target_weight = _number(row.get("target"))
        delta = (
            (target_weight - actual) * total_value / 100
            if target_weight is not None and actual is not None and total_value is not None
            else None
        )
        rebalance_rows.append({**row, "value_delta": delta})
    from niveshdristi.services.personal_features import build_portfolio_radar

    visual_holdings = [row for row in rows if row.get("quantity") is not None]
    visuals = {
        "treemap": [
            {
                "symbol": row["symbol"],
                "sector": row.get("sector") or "Unmapped",
                "weight_pct": row.get("weight_pct"),
                "period_change_pct": row.get("momentum_pct"),
            }
            for row in visual_holdings
            if isinstance(row.get("weight_pct"), (int, float))
        ],
        "correlation_pairs": analysis.get("correlation_pairs", []),
        "radar": build_portfolio_radar(
            visual_holdings,
            _number(analysis.get("diversification_score")),
            _number(risk.get("volatility_annual_pct")),
        ),
        "source": "local holdings, stored daily closes, and stored company fundamentals",
    }
    return {
        "status": "ok" if selected else "empty",
        "portfolios": names,
        "portfolio": {
            "name": selected.get("portfolio") if selected else None,
            "source_file": source_file,
            "imported_at": import_time,
            "row_count": row_count,
            "imported_seconds_ago": import_age_s,
            "updated_seconds_ago": snapshot.get("age_s"),
            "freshness": "DELAYED",
            "feed_state": feed.get("state"),
        },
        "user": {"display_name": display_name},
        "settings": {
            "cash_balance": cash,
            "benchmark_symbol": profile_symbols,
            "risk_free_rate_annual_pct": _number(policy.get("risk_free_rate_annual_pct")),
            "ltcg_holding_days": holding_period,
            "ltcg_tax_rate_pct": long_rate,
            "short_term_tax_rate_pct": short_rate,
            "asset_class_targets": class_targets,
            "asset_class_drift_tolerance_pct": _number(
                policy.get("asset_class_drift_tolerance_pct")
            ),
            "settings_file": "settings.json",
            "manual_prices_file": "manual_prices.json",
            "analysis_policy_file": "analysis_policy.json",
            "goals_file": "goals.json",
            "asset_class_mapping_file": "asset_class_mapping.json",
        },
        "market_labels": market_labels(),
        "benchmark_symbol": profile_symbols,
        "source": SOURCE,
        "fix_command": (
            'python -m niveshdristi portfolio import "<path-to-your-holdings.csv>" --preview'
        ),
        "kpis": {
            "total_value": total_value if rows else None,
            "holdings_value": (
                sum(row["value"] for row in holding_rows) if holdings_complete else None
            ),
            "total_value_reason": None
            if total_value_complete
            else "n/a: cash balance must be set and all holdings need a stored or manual price",
            "today_change": sum(
                row["daily_change"]
                for row in rows
                if isinstance(row.get("daily_change"), (int, float))
            )
            if any(isinstance(row.get("daily_change"), (int, float)) for row in rows)
            else None,
            "cost_return_pct": (
                (sum(row["value"] for row in holding_rows) / total_cost - 1) * 100
                if cost_complete and total_cost
                else None
            ),
            "cash_balance": cash,
            "projected_annual_income": dividends_total if dividend_known else None,
            "average_yield_pct": dividends_total / total_value * 100
            if dividend_known and total_value
            else None,
            "dividend_status": "estimate from last 12 months, not guaranteed"
            if dividend_known
            else "n/a: fetch stored dividend history",
        },
        "health": {
            "score": analysis.get("diversification_score"),
            "label": "Diversification score",
            "formula": analysis.get("diversification_formula"),
            "volatility_annual_pct": risk.get("volatility_annual_pct"),
            "sharpe": risk.get("sharpe"),
            "sharpe_status": risk.get("sharpe_status"),
            "beta": risk.get("beta"),
            "drawdown_pct": risk.get("drawdown_pct"),
            "status": risk.get("status"),
        },
        "goals": goals,
        "time_machine": time_machine,
        "performance": series,
        "allocation": {
            "classes": class_rows,
            "sectors": sector_rows,
            "target_source": "local analysis_policy.json; user assumptions",
            "drift_tolerance_pp": _number(policy.get("asset_class_drift_tolerance_pct")),
            "largest_drift": largest_drift,
            "unmapped": [
                row["symbol"]
                for row in rows
                if row.get("quantity") is not None and row.get("asset_class") is None
            ],
            "fix_command": "edit %LOCALAPPDATA%\\NiveshDristi\\user\\asset_class_mapping.json",
        },
        "dividends": {
            "annual_estimate": dividends_total if dividend_known else None,
            "months": [
                {
                    "month": month,
                    "estimate": dividend_months.get(((today.month + month - 1) % 12) + 1),
                }
                for month in range(1, 13)
            ],
            "next_payouts": next_payouts,
            "daily_history": [{"date": day, "amount": amount}
                              for day, amount in sorted(dividend_days.items())],
            "label": "estimate from last 12 months, not guaranteed"
            if dividend_known
            else "n/a: stored dividend history unavailable",
            "fix_command": FIX_FETCH,
        },
        "stress": {
            "scenarios": stress_scenarios,
            "label": "linear beta approximation, not a forecast",
        },
        "tax": {
            "holdings": tax_rows,
            "label": "verify current rates, not tax advice",
            "as_of": today.isoformat(),
            "holding_period_days": holding_period,
            "status": "INSUFFICIENT DATA"
            if any(item["holding_days"] is None for item in tax_rows)
            else "estimate only",
        },
        "insights": insights,
        "analysis": {
            "actions": analysis.get("actions", []),
            "triggers": analysis.get("triggers", []),
            "swap_candidates": analysis.get("swap_candidates", []),
            "correlation_pairs": analysis.get("correlation_pairs", []),
        },
        "visuals": visuals,
        "rebalance": {
            "class_rows": rebalance_rows,
            "status": "what-if only; no execution",
            "estimated_costs": None,
            "cost_status": (
                "n/a until target classes and applicable cost assumptions are configured"
            ),
        },
        "holdings": rows,
    }


def _stress_result(
    label: str, shock_pct: float, sector: str | None, rows: list[dict[str, Any]]
) -> dict[str, Any]:
    effects = []
    for row in rows:
        applies = sector is None or row.get("sector") == sector
        beta = row.get("beta")
        value = row.get("value")
        effect = (
            value * beta * shock_pct / 100
            if applies and isinstance(value, (int, float)) and isinstance(beta, (int, float))
            else None
        )
        effects.append(
            {
                "symbol": row.get("symbol"),
                "shock_pct": shock_pct,
                "impact": effect,
                "status": "linear beta approximation, not a forecast",
            }
        )
    available = [item["impact"] for item in effects if isinstance(item.get("impact"), (int, float))]
    return {
        "name": label,
        "shock_pct": shock_pct,
        "impact": sum(available) if available else None,
        "holdings": effects,
        "status": "linear beta approximation, not a forecast",
    }
