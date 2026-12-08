# Local portfolio and market display design

## Data boundaries

- Fund, paper, engine, backtest, and simulated snapshots remain unchanged.
- Personal holdings are imported from a local CSV and saved below
  `%LOCALAPPDATA%\NiveshDristi\user` (or `NDR_USER_DATA_DIR`). The API has
  no personal upload or read endpoint; this avoids exposing those files to
  LAN clients. Import history stores counts and a source basename, never rows.
- Yahoo Explorer history is a separate display-only store. Its provider,
  source and fetch timestamp remain visible; unavailable fields stay null.
- A missing sector, benchmark weight, price series, or index series results in
  `INSUFFICIENT DATA`, never an inferred value.

## Personal portfolio rules

`services/personal_analytics.py` is a pure display calculation. Diversification is
`100 × (1 − Σ(weight_fraction²))`, clipped to 0–100. The default single-name
concentration review threshold is 20%; benchmark overweight/underweight
triggers are 5 percentage points. These are editable user policy values, not
market facts. The actions are HOLD when no configured trigger fires, ADD or
TRIM for configured benchmark gaps, TRIM for the concentration threshold,
SELL-REVIEW for an explicitly user-supplied thesis flag, SWAP only when a
candidate is explicitly user-supplied, and INSUFFICIENT DATA when a needed
price is absent. Candidate ordering, when candidates are provided, scores
`100 − current portfolio weight percentage`; it does not claim company quality.

Volatility uses sample standard deviation of daily returns annualized by
`sqrt(252)`. Drawdown uses the maximum peak-to-trough decline in supplied
prices. Correlation and beta use only overlapping supplied observations;
otherwise the UI says insufficient data. Event and price-level triggers are
user-entered reminders, never forecasts. LTCG holding days and the optional
tax-rate estimate are configurable; estimated taxes always say “verify current
rates.” No benchmark weights or tax rates are bundled as facts.

## Interface

The Streamlit **My Portfolio** screen is the local import and private holdings
view. The Next.js views remain read-only market, Explorer, stock, watchlist,
screening and simulated paper views. The shared light/dark tokens and cards
are in `web/src/app/globals.css`; Streamlit uses static local CSS from
`ui/style.py`. Indian rupee display uses the existing `en-IN` format helpers.

Every personal-analysis screen carries this notice:

> Educational analysis from transparent rules, not SEBI-registered investment
> advice. Past data does not predict returns. Verify before acting.

## Web presentation

The Next.js application is a read-only companion to the local Streamlit
portfolio app. Its routes are `/` (dashboard), `/market`, `/screener`,
`/explorer`, `/stock/[symbol]`, `/watchlist`, `/holdings`, `/orders`,
`/trades`, `/pnl`, `/paper`, `/signals`, `/backtest`, and `/settings`.
Paper and ledger routes display simulated records; they do not submit
orders or change a fund.

`web/src/app/globals.css` owns the light and dark theme tokens, spacing,
contrast, responsive layout and reduced-motion behavior. The shared
`web/src/components/ui.tsx` components provide cards, stats, badges, signed
price changes, sortable tables, skeletons, empty/error states and tabs.
`web/src/components/shell.tsx` provides navigation, theme control, company
search, market/data status and the simulated-ledger banner. Screens use
`web/src/lib/format.ts` for profile-driven currency, number, percentage and
date formatting; the API settings response supplies currency, timezone and
digit grouping. Missing or unavailable source values remain `n/a` or
“not available.”

Market, Screener, Explorer, Stock and Watchlist display stored market or
third-party data with source/status labels. The dashboard and ledger views
read the selected fund's stored snapshots. They do not combine external
Explorer data with fund calculations. The browser app has no personal
holdings import/read route; the My Portfolio card links to the local
Streamlit interface.
