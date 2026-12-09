"""App shell + navigation (NEW, P8-S3). Paper Fund is fully built; other
pages render the standard unavailable panel until their phase."""

from __future__ import annotations

import os

import streamlit as st

PAGES = ("Overview", "Watchlist", "Stock Detail", "Holdings", "Orders",
         "Market Overview", "Deep-Dive", "Signals", "Backtest Lab",
         "Paper Fund", "Settings", "My Portfolio")

# P19-LOOK S2: icons in the sidebar via format_func (values stay the bare
# page names, so existing widget interactions and tests keep working).
_PAGE_ICONS = {"Overview": "📈", "Watchlist": "🔎", "Stock Detail": "📊",
               "Holdings": "💼", "My Portfolio": "👤", "Orders": "🧾", "Market Overview": "🌐",
               "Deep-Dive": "🔬", "Signals": "✨", "Backtest Lab": "🧪",
               "Paper Fund": "📁", "Settings": "⚙️"}


def _page_icon(label: str) -> str:
    return f"{_PAGE_ICONS.get(label, '')} {label}".strip()


def render_app() -> None:
    st.set_page_config(page_title="NiveshDristi", layout="wide")
    from niveshdristi.ui.style import inject_style

    inject_style()
    st.title("NiveshDristi — educational research tool")
    page = st.sidebar.radio("Navigation", PAGES,
                            format_func=_page_icon,
                            index=PAGES.index("Paper Fund"))
    from niveshdristi.services import market_labels, read_fund

    fund_id = st.session_state.get("fund_id") or os.environ.get(
        "NDR_FUND_ID", "paper_test")
    base = st.session_state.get("fund_base") or os.environ.get("NDR_FUND_BASE")
    try:
        payload = read_fund(fund_id, base=base)
    except Exception as exc:  # noqa: BLE001 - UI must not crash on state
        st.error(f"fund unreadable: {exc}")
        if "ledger missing" in str(exc):
            from niveshdristi.services.external_store import external_store_dir

            store = external_store_dir()
            universe = market_labels().get("default_universe", "")
            fund_base = base or os.environ.get("NDR_FUND_BASE", "<fund base>")
            st.caption(
                "This fund has not been built yet. Build it locally with: "
                f'python tools/build_external_paper.py --store "{store}" '
                f'--fund-base "{fund_base}" --fund-id {fund_id} '
                f"--capital <amount> --universe {universe}"
            )
        return
    labels = payload.get("market_labels") or market_labels()
    _render_header(payload, labels)
    if page == "Overview":
        from niveshdristi.ui.overview_page import render_fund_overview

        overview = {**payload}
        from niveshdristi.services.fund_overview import fund_overview as _fo

        try:
            overview = _fo(fund_id, base=base)
        except Exception as exc:  # noqa: BLE001 - fallback reason remains visible
            overview = {**payload, "kpis": None}
            st.caption(f"Overview details unavailable: {type(exc).__name__}: {exc}")
        overview["fund_base"] = base
        render_fund_overview(overview, labels)
    elif page == "Watchlist":
        from niveshdristi.ui.watchlist_page import render_watchlist

        overview = {**payload, "fund_base": base}
        render_watchlist(overview, labels)
    elif page == "Stock Detail":
        from niveshdristi.ui.stock_detail_page import render_stock_detail

        symbol = st.session_state.get("dive_symbol") or sorted(
            payload["positions"] and
            [p["instrument"]["symbol"] for p in payload["positions"]]
            or ["SYN090"])[0]
        st.session_state["dive_symbol"] = symbol
        st.session_state["dive_symbol"] = (
            st.text_input('Stock ticker', value=symbol).strip().upper()
        )
        symbol = st.session_state["dive_symbol"]
        detail = {**payload, "dive_symbol": symbol, "fund_base": base}
        render_stock_detail(detail, labels)
    elif page == "Holdings":
        from niveshdristi.ui.holdings_page import render_holdings

        overview = {**payload, "fund_base": base}
        render_holdings(overview, labels)
    elif page == "My Portfolio":
        from niveshdristi.ui.personal_portfolio_page import render_personal_portfolio

        render_personal_portfolio()
    elif page == "Orders":
        from niveshdristi.ui.orders_page import render_orders

        overview = {**payload, "fund_base": base}
        render_orders(overview, labels)
    elif page == "Market Overview":
        from niveshdristi.services.market_view import market_overview
        from niveshdristi.ui.market_page import render_market_overview

        try:
            mo = market_overview(fund_id, base=base)
        except Exception as exc:  # noqa: BLE001
            mo = {"as_of": payload["as_of"], "last_data_session": None,
                  "holiday_note": f"unavailable: {exc}", "unavailable": []}
        render_market_overview(mo, labels)
    elif page == "Signals":
        from niveshdristi.services.market_view import signals_board
        from niveshdristi.ui.market_page import render_signals_board

        try:
            rows = signals_board(fund_id, base=base)
        except Exception:  # noqa: BLE001
            rows = []
        render_signals_board(rows, payload, labels)
    elif page == "Deep-Dive":
        from niveshdristi.services.deep_dive import compare, deep_dive
        from niveshdristi.ui.deep_dive_page import render_compare, render_deep_dive

        symbol = st.session_state.get("dive_symbol") or sorted(
            payload["positions"] and
            [p["instrument"]["symbol"] for p in payload["positions"]]
            or ["SYN090"])[0]
        other = "SYN091" if symbol != "SYN091" else "SYN090"
        try:
            dd = deep_dive(symbol, fund_id, base=base)
            render_deep_dive(dd, labels)
            st.divider()
            render_compare(compare(symbol, other, fund_id, base=base), labels)
        except Exception as exc:  # noqa: BLE001
            import traceback

            st.error(f"deep-dive unavailable: {type(exc).__name__}: {exc}")
            st.text(traceback.format_exc()[-600:])
    elif page == "Backtest Lab":
        from niveshdristi.ui.backtest_page import render_backtest_lab

        render_backtest_lab(payload, labels)
    elif page == "Paper Fund":
        from niveshdristi.ui.paper_page import render_paper_fund

        render_paper_fund(payload, labels)
    elif page == "Settings":
        from niveshdristi.ui.paper_detail_page import render_settings

        render_settings(payload, labels)
    else:
        from niveshdristi.ui.banners import render_banners, render_footer, unavailable_panel

        render_banners(payload)
        unavailable_panel(page)
        render_footer(payload, labels)


def _render_header(payload: dict, labels: dict) -> None:
    """P19-LOOK S2: top header bar — fund name + market chip + status
    pills + a DATA LIMITATIONS popover with the full list. Native
    widgets only; the mandatory banner strip still renders per page."""
    head = st.columns([2, 1, 1])
    with head[0].container(key="headerhero"):
        st.caption(f"Fund: {payload.get('fund_id', '')}")
        if payload.get("kpis"):
            st.metric("Fund value (last close)",
                      str(payload["kpis"].get("fund_value")))
        else:
            st.metric("Cash", _fund_value(payload))
    with head[1].container(key="statuspill_market"):
        st.caption("market")
        st.write(f"{labels.get('market_name', '')} "
                 f"({labels.get('currency_code', '')})")
        verify = payload.get("verify", "n/a")
        halted = payload.get("halted")
        st.caption(f"ledger verify: {verify}")
        st.caption("kill-switch: HALTED" if halted
                   else "kill-switch: not halted")
    with head[2].container(key="statuspill_status"):
        limitations = payload.get("limitation_codes") or []
        rates = bool(payload.get("rates_banner"))
        st.caption("status")
        st.write("COSTS NOT MODELED"
                 if "costs_not_modeled" in limitations
                 else ("RATES UNVERIFIED" if rates else "rates ok"))
        if limitations:
            with st.popover("DATA LIMITATIONS"):
                st.caption("codes carried by this fund's header:")
                st.text(", ".join(sorted(limitations)))


def _fund_value(payload: dict) -> str:
    kpis = payload.get("kpis") or {}
    return str(kpis.get("fund_value") or
               (payload.get("cash") if payload.get("cash") is not None
                else "—"))


# AppTest executes this FILE as a script; the Streamlit server does too.
if __name__ == "__main__":
    render_app()
