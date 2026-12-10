# Local portfolio and market display design

## Data boundaries

- Fund, paper, engine, backtest, and simulated snapshots remain unchanged.
- Personal holdings are imported from a local CSV and saved below
  `%LOCALAPPDATA%\NiveshDristi\user` (or `NDR_USER_DATA_DIR`). Import history
  stores counts and a source basename, never rows. The sole dashboard data
  route is GET-only, requires the server to bind to `127.0.0.1`, checks Host
  and Origin, sends `Cache-Control: no-store`, and returns 404 in LAN mode.
  It reads only that local user directory and never logs portfolio names,
  query values, or holdings contents.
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
view. The Next.js **My Portfolio** dashboard is a local read-only view of the
same imported files and stored data; its only personal-data endpoint is the
guarded loopback GET route. Market, Explorer, stock, watchlist, screening,
and simulated paper views remain read-only. The shared light/dark tokens and
cards are in `web/src/app/globals.css`; Streamlit uses static local CSS from
`ui/style.py`. Currency display is driven by the market profile through
`web/src/lib/format.ts`.

Every personal-analysis screen carries this notice:

> Educational analysis from transparent rules, not registered investment
> advice. Past data does not predict returns. Verify before acting.

## Web presentation

The Next.js application is a read-only companion to the local Streamlit
portfolio app. Its routes are `/` (personal dashboard), `/rebalance`,
`/dividends`, `/goals`, `/stress`, `/tax`, `/market`, `/screener`,
`/explorer`, `/stock/[symbol]`, `/watchlist`, `/holdings`, `/orders`,
`/trades`, `/pnl`, `/paper`, `/signals`, `/backtest`, `/settings`, and the
unlinked opt-in `/design-preview`.
Market pages are grouped under Market Insights; ledger routes are grouped
under Paper and marked simulated. They do not submit orders or change a fund.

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
third-party data with source/status labels. The personal dashboard displays
only local imported holdings and stored prices; it keeps them separate from
the simulated fund snapshots. The import drawer links to the local Streamlit
uploader. The dashboard route has no write method. Personal settings and
manual-price files remain editable only on the local machine.

The optional `/design-preview` route is disabled unless
`NEXT_PUBLIC_DESIGN_PREVIEW=1` is set when starting the web app. Its clearly
invented labels and values are layout samples only. It is not linked from
navigation and is never used by the real dashboard.

The main dashboard reads stored or local prices and leaves missing values
unavailable. Performance is a current-holdings backcast unless dated lots
exist; the chart labels this limitation. Dividend values are estimates from
stored history and never imply a future payout date without a stored event.
Stress results are linear beta approximations, and tax rates are configurable
assumptions marked for verification.

## Local file examples

These examples use fictional labels and values. They are documentation
fixtures only; keep real files under the local user directory and never in
the repository.

`goals.json`:

```json
{
  "goals": [
    {
      "name": "Example education goal",
      "target_amount": 500000,
      "target_date": "2032-01-01",
      "share_pct": 10,
      "monthly_contribution": 5000,
      "assumed_return_annual_pct": 6
    }
  ]
}
```

`manual_prices.json`:

```json
{
  "prices": {
    "DEMO-GOLD-UNIT": {"price": 1234.5, "as_of": "2026-12-01"}
  }
}
```

## Local lock and motion

The web passcode is a convenience lock for this local app, not encryption.
Anyone with file access to the user's data directory can reset it or read the
local files. The API stays on localhost; the lock does not make LAN exposure
safe. Passcode hashes and the separate session-signing secret are stored under
`%LOCALAPPDATA%\NiveshDristi\user` (or `NDR_USER_DATA_DIR`). The login page
states this limitation directly.
On first run, the local proxy offers setup; **Skip for now** stores a seven-day
preference in the same user directory. Settings remains a route back to setup.

Motion preference is local to the browser in `localStorage` key `nd-motion`.
Full, Reduced, and Off are available; without a saved choice the OS reduced
motion preference is used. Canvas effects stop on hidden tabs and pause or
reduce under the motion preference and low-frame-rate guard. The lock screen's
canvas is generated decoration and never represents market prices or holdings.

Time Machine values current holdings against stored historical closes; they
are a backcast, not actual historical portfolio returns. Goal bands use a fixed
seed, the user's assumed return and monthly contribution, and measured stored
portfolio volatility; they are simulations, not forecasts. The analytics
treemap uses holding weight and stored-period change. Correlation links use
stored daily returns and the selected threshold. Radar axes expose their
formulas and sources. The mood indicator combines the configured universe's
stored advancer share with the stored volatility-index historical percentile;
it is not a prediction. Dividend dates are taken from stored events and the
next-twelve-month income is a historical estimate, not a guaranteed payout.
The rebalance playground is local UI state only: it creates no order and sends
no write request.

`asset_class_mapping.json`:

```json
{
  "DEMO-GOLD-UNIT": "Gold",
  "DEMO-INTL-UNIT": "Global"
}
```
