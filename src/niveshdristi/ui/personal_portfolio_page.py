"""Local file import and display for personal holdings."""

from __future__ import annotations

import json
import tempfile
from pathlib import Path
from typing import Any

import streamlit as st


def render_personal_portfolio() -> None:
    from niveshdristi.services.personal_analytics import (
        analyze_portfolio,
        format_money_value,
        load_policy,
        save_policy,
    )
    from niveshdristi.services.personal_holdings import (
        external_store_symbol,
        list_portfolios,
        parse_holdings,
        preview,
        save_import,
        user_data_dir,
    )

    st.header("My Portfolio")
    st.warning("Private local import. MY HOLDINGS are separate from SIMULATED funds.")
    st.caption(
        "Educational analysis from transparent rules, not registered investment advice. "
        "Past data does not predict returns. Verify before acting."
    )
    from niveshdristi.services.external_store import read_health_status

    health = read_health_status()
    with st.sidebar.expander("Data status"):
        st.write(f"Feed: {health['feed']['state']}")
        st.write(f"Market: {health['market_state']}")
        st.write(f"Snapshot age: {health['live_snapshot_age_s']}")
        st.write(f"Last error: {health['feed']['last_error'] or 'none reported'}")
        st.write(f"Next retry: {health['feed']['next_retry_s']}")
    upload = st.file_uploader("Choose a holdings CSV", type=["csv"], key="personal_holdings_csv")
    if upload is not None:
        mapping_text = st.text_input("Optional mapping: symbol=Ticker,quantity=Qty")
        custom = {}
        for pair in mapping_text.split(","):
            field, separator, header = pair.partition("=")
            if separator and field.strip() and header.strip():
                custom[field.strip()] = header.strip()
        temp_path: Path | None = None
        try:
            with tempfile.NamedTemporaryFile(suffix=".csv", delete=False) as handle:
                temp_path = Path(handle.name)
                handle.write(upload.getvalue())
            view = preview(temp_path, custom)
            st.write({"headers": view["headers"], "mapped": view["mapping"],
                      "portfolio_count": view["portfolio_count"],
                      "holding_count": view["holding_count"],
                      "unparsed_row_numbers": view["unparsed_rows"]})
            if view["unparsed_rows"]:
                st.info(
                    "Some rows could not be parsed; see row numbers above. "
                    "No row contents are shown."
                )
            if st.button("Import to this device", type="primary"):
                result = save_import(parse_holdings(temp_path, custom), upload.name)
                st.success(f"Imported {result['holding_count']} holdings across "
                           f"{result['portfolio_count']} portfolios to the local user directory.")
        except (OSError, ValueError) as exc:
            st.error(f"Import preview unavailable: {type(exc).__name__}: {exc}")
        finally:
            if temp_path is not None:
                temp_path.unlink(missing_ok=True)
    root = user_data_dir()
    portfolios = list_portfolios(root)
    if not portfolios:
        st.info("No personal holdings imported on this device yet.")
        return
    selected = st.selectbox("Portfolio", [row.get("portfolio", "Portfolio") for row in portfolios])
    portfolio = next(row for row in portfolios if row.get("portfolio") == selected)
    holdings = portfolio.get("holdings", [])
    from niveshdristi.services.external_store import read_external_stock

    market: dict[str, dict[str, Any]] = {}
    for holding in holdings:
        symbol = holding["symbol"]
        base_symbol = external_store_symbol(symbol)
        stock = read_external_stock(symbol) or read_external_stock(base_symbol)
        if stock is None:
            market[symbol] = {}
            continue
        bars = stock["history"]["bars"]
        details = stock.get("details") or {}
        profile = details.get("profile") or {}
        market[symbol] = {
            "price": bars[-1].get("close") if bars else None,
            "prices": [bar["close"] for bar in bars if bar.get("close") is not None],
            "price_rows": bars,
            "sector": profile.get("sector"), "industry": profile.get("industry"),
            "cap_bucket": (stock.get("fundamentals") or {}).get("market_cap_bucket"),
            "fetched_at": ((stock.get("fundamentals") or {}).get("fetched_at")
                           or stock["history"]["meta"].get("fetched_at")),
            "source": "Yahoo Finance via yfinance, unverified, possibly delayed",
        }
    policy = load_policy()
    from niveshdristi.services.labels import benchmark_symbol

    benchmark_symbol_value = benchmark_symbol()
    index_stock = read_external_stock(benchmark_symbol_value)
    index_rows = index_stock["history"]["bars"] if index_stock else []
    analysis = analyze_portfolio(holdings, market,
                                 benchmark_weights=policy.get("benchmark_weights"),
                                 policy=policy, benchmark_returns=index_rows)
    st.caption("MY HOLDINGS · local only · separate from paper/demo funds")
    metrics = st.columns(5)
    metrics[0].metric("Portfolio value", format_money_value(analysis["total_value"]))
    metrics[1].metric("Top holding", "not available" if analysis["top1_weight_pct"] is None
                      else f"{analysis['top1_weight_pct']:.1f}%")
    metrics[2].metric("Diversification score", "not available"
                      if analysis["diversification_score"] is None
                      else f"{analysis['diversification_score']:.1f}/100")
    metrics[3].metric("Concentration HHI", "not available"
                      if analysis["hhi"] is None else f"{analysis['hhi']:.3f}")
    metrics[4].metric("Top 5 weight", "not available"
                      if analysis["top5_weight_pct"] is None
                      else f"{analysis['top5_weight_pct']:.1f}%")
    st.caption(analysis["diversification_formula"])
    st.subheader("Allocation vs benchmark")
    allocation_tabs = st.tabs(["Sector", "Industry", "Cap bucket"])
    for tab, dimension in zip(allocation_tabs, ("sector", "industry", "cap_bucket"), strict=True):
        with tab:
            groups = analysis["allocation"][dimension]
            sector_benchmark = analysis["benchmark_sector"]
            benchmark_values = (
                sector_benchmark.get("weights", {})
                if dimension == "sector" and sector_benchmark.get("status") == "ok"
                else policy["benchmark_weights"].get(dimension, {})
            )
            if groups:
                chart_columns = st.columns(2)
                for column, title, values in (
                    (chart_columns[0], "Current", groups),
                    (chart_columns[1], "Benchmark", benchmark_values),
                ):
                    with column:
                        st.caption(title)
                        if values:
                            st.vega_lite_chart({
                                "data": {"values": [{"label": label, "weight": weight}
                                                     for label, weight in values.items()]},
                                "mark": {"type": "arc", "innerRadius": 55},
                                "encoding": {
                                    "theta": {"field": "weight", "type": "quantitative"},
                                    "color": {"field": "label", "type": "nominal"},
                                    "tooltip": ["label", "weight"],
                                },
                            }, width="stretch")
                        else:
                            if dimension == "sector":
                                hint = sector_benchmark.get("hint")
                                st.caption(
                                    f"{sector_benchmark['status']}: "
                                    f"{sector_benchmark.get('label', 'coverage unavailable')}. "
                                    f"{hint or 'Set sector weights in the local policy file.'}"
                                )
                            else:
                                st.caption("INSUFFICIENT DATA: supply benchmark weights in policy.")
                if dimension == "sector" and sector_benchmark.get("status") == "ok":
                    st.caption(sector_benchmark.get("label", "approximation"))
                st.write({"current weight %": groups,
                          "benchmark delta pp": analysis["benchmark_deltas_pp"][dimension]
                          or "INSUFFICIENT DATA: enter benchmark weights in Policy settings"})
            else:
                st.info(f"INSUFFICIENT DATA: {dimension} fundamentals or prices are missing.")
    display_rows = []
    action_by_symbol = {row["symbol"]: row for row in analysis["actions"]}
    for row in analysis["holdings"]:
        action = action_by_symbol.get(row["symbol"], {})
        display_rows.append({"Ticker": row["symbol"], "Quantity": row["quantity"],
                             "Price": (row.get("price") if row.get("price") is not None
                                       else "not available"),
                             "Weight %": (row.get("weight_pct")
                                          if row.get("weight_pct") is not None
                                          else "not available"),
                             "Data fetched at": row.get("fetched_at") or "not available",
                             "Action": action.get("action"), "Reason": action.get("reason"),
                             "LTCG holding status": row["ltcg_period_status"],
                             "Estimated gain": row.get("estimated_gain")
                             if row.get("estimated_gain") is not None else "not available",
                             "Estimated tax": row.get("estimated_tax")
                             if row.get("estimated_tax") is not None else "not available"})
    st.subheader("Holdings and rule explanations")
    st.dataframe(display_rows, hide_index=True, width="stretch")
    for action in analysis["actions"]:
        with st.expander(f"{action['symbol']} · {action['action']} · Why?"):
            st.write(action["reason"])
    st.subheader("Risk and rebalance")
    st.write({"correlation pairs": analysis["correlation_pairs"],
              "benchmark beta": analysis["benchmark_beta_status"],
              "rebalance what-if": analysis["what_if_rebalance"],
              "swap candidates": analysis["swap_candidates"],
              "user-defined event/level triggers": analysis["triggers"] or "none configured"})
    symbols = [row["symbol"] for row in analysis["holdings"]]
    correlations = {symbol: {other: (1.0 if symbol == other else None)
                             for other in symbols} for symbol in symbols}
    for pair in analysis["correlation_pairs"]:
        correlations[pair["left"]][pair["right"]] = pair["correlation"]
        correlations[pair["right"]][pair["left"]] = pair["correlation"]
    if symbols:
        import pandas as pd

        heatmap = pd.DataFrame.from_dict(correlations, orient="index")[symbols]
        st.subheader("Correlation heatmap")
        st.dataframe(heatmap.style.background_gradient(cmap="RdYlGn", vmin=-1, vmax=1),
                     width="stretch")
        st.caption("Blank cells mean insufficient overlapping price history.")
    st.write({"risk by holding": analysis["risk_by_holding"],
              "beta vs benchmark": analysis["benchmark_beta"]
              if analysis["benchmark_beta"] is not None else "INSUFFICIENT DATA"})
    st.caption(analysis["banner"])
    st.caption(analysis["tax_estimate_label"])
    st.caption(
        "Yahoo Finance via yfinance, unverified, possibly delayed; row timestamps shown above."
    )
    with st.expander("Policy settings"):
        columns = st.columns(3)
        max_single = columns[0].number_input(
            "Single holding cap %", value=float(policy["max_single_weight_pct"]),
            min_value=0.0, max_value=100.0,
        )
        trim = columns[1].number_input(
            "Trim above benchmark (pp)", value=float(policy["trim_overweight_pct"]),
            min_value=0.0, max_value=100.0,
        )
        add = columns[2].number_input(
            "Add below benchmark (pp)", value=float(policy["add_underweight_pct"]),
            min_value=0.0, max_value=100.0,
        )
        benchmark_text = st.text_area(
            "Benchmark weights JSON (sector, industry, cap_bucket, symbol)",
            value=json.dumps(policy.get("benchmark_weights", {}), indent=2),
        )
        swap_text = st.text_area(
            "User-curated swap candidates JSON (current ticker to candidate list)",
            value=json.dumps(policy.get("swap_candidates", {}), indent=2),
        )
        review_text = st.text_input(
            "Sell-review tickers (comma-separated; human review only)",
            value=",".join(policy.get("sell_review_symbols", [])),
        )
        trigger_text = st.text_area(
            "User event/price-level triggers JSON (ticker to event / price_level)",
            value=json.dumps(policy.get("triggers", {}), indent=2),
        )
        if st.button("Save local policy"):
            try:
                benchmark_weights = json.loads(benchmark_text)
                swap_candidates = json.loads(swap_text)
                triggers = json.loads(trigger_text)
                if (isinstance(benchmark_weights, dict) and isinstance(swap_candidates, dict)
                        and isinstance(triggers, dict)):
                    save_policy({**policy, "max_single_weight_pct": max_single,
                                 "trim_overweight_pct": trim, "add_underweight_pct": add,
                                 "benchmark_weights": benchmark_weights,
                                 "swap_candidates": swap_candidates, "triggers": triggers,
                                 "sell_review_symbols": [value.strip().upper()
                                                          for value in review_text.split(",")
                                                          if value.strip()]})
                    st.success("Policy saved in the local user directory.")
                else:
                    st.error(
                        "Policy was not saved: benchmark, swap and trigger settings "
                        "must be JSON objects"
                    )
            except (ValueError, TypeError) as exc:
                st.error(f"Policy was not saved: {exc}")

