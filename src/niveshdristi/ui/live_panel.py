"""Optional fragment for read-only live quote panels from the local API."""

from __future__ import annotations

import streamlit as st


def render_live_symbols(symbols: list[str]) -> None:
    from niveshdristi.services.external_store import read_live_snapshot

    @st.fragment(run_every="5s")
    def panel() -> None:
        data = read_live_snapshot(symbols)
        if data["stale"]:
            st.caption("Live feed not running — start: "
                       "python -m niveshdristi data live-refresh "
                       f"--symbols {','.join(symbols)}")
            return
        errors = [row for row in data.get("quotes", [])
                  if row.get("status") in ("error", "rate_limited")]
        for row in errors:
            st.caption(str(row.get("error") or
                           f"Yahoo returned no usable quote for {row.get('symbol')}"))
        for symbol in data.get("missing_symbols", []):
            st.caption(f"No recent quote for {symbol} in the feed snapshot")
        st.caption("DELAYED / UNVERIFIED · Yahoo Finance via yfinance, "
                   "unverified, possibly delayed; not fund data")
        st.caption(f"{data.get('market_state', 'not available')} · fetched at "
                   f"{data.get('updated_at', 'not available')} · "
                   f"updated {data['age_s']}s ago")
        previous = st.session_state.setdefault("live_previous", {})
        for row in data.get("quotes", []):
            last = row.get("last") if row.get("last") is not None else "not available"
            symbol = row.get("symbol")
            before = previous.get(symbol)
            if isinstance(last, (int, float)) and isinstance(before, (int, float)):
                if last > before:
                    st.success(f"↑ {symbol}: {last}")
                elif last < before:
                    st.error(f"↓ {symbol}: {last}")
                else:
                    st.write(f"{symbol}: {last}")
            else:
                st.write(f"{symbol}: {last}")
            if isinstance(last, (int, float)):
                previous[symbol] = last

    panel()
