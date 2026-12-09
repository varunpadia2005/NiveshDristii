# Local stack runbook

The stack is a read-only research display. It has no broker login or trading
connection. Yahoo Finance via yfinance data is unverified and possibly delayed.
Keep the API on localhost unless you deliberately use `-Lan` on a trusted home
network; the API has no login and must not be exposed to the internet.

## One-time setup (PowerShell)

```powershell
Set-Location 'D:\Nivesh Dristi\NiveshDristii'
Set-ExecutionPolicy -Scope Process Bypass
python --version                         # Python 3.13
python -m venv '.venv'
& '.\.venv\Scripts\Activate.ps1'
python -m pip install -e .
Set-Location 'web'
npm ci                                   # preserves package-lock.json
Set-Location '..'
$env:NDR_EXPLORE_DIR = Join-Path $env:LOCALAPPDATA 'NiveshDristi\explore'
$env:NDR_FUND_BASE = 'D:\Nivesh Dristi\real_paper_funds'
$env:NDR_FUND_ID = 'real_nifty50_paper'
```

The environment variables are needed in each new terminal. The launcher has
the same external-store and fund-base defaults if they are not set. Use an
existing project environment instead of creating `.venv` if you already have
one with the dependencies installed.

## First data fetch and simulated fund

These commands make Yahoo requests in **your** network-enabled terminal. They
do not write into `demo_synthetic` or the repository. Check the output's
ok/failed/skipped counts and per-ticker errors before building the fund.

```powershell
Set-Location 'D:\Nivesh Dristi\NiveshDristii'
python -m niveshdristi data store-yahoo --tickers RELIANCE,TCS,HDFCBANK --period 1y --out "$env:NDR_EXPLORE_DIR"
python -m niveshdristi data store-yahoo --universe nifty50 --period 5y --out "$env:NDR_EXPLORE_DIR"
$capital = [double](Read-Host 'Paper starting capital in INR')
python 'tools\build_external_paper.py' --store "$env:NDR_EXPLORE_DIR" --fund-base "$env:NDR_FUND_BASE" --fund-id "$env:NDR_FUND_ID" --capital $capital --universe nifty50
```

The builder requires a stored universe and at least 126 common complete daily
sessions. It creates a **new** paper fund and refuses `demo_synthetic`. It does
not place Yahoo data into existing fund snapshots. The configured `nifty50`
file currently produces a 49-ticker warning; review the list before relying on
its membership.

## Day-to-day commands

```powershell
Set-Location 'D:\Nivesh Dristi\NiveshDristii'
& 'tools\nd_run.ps1' start
& 'tools\nd_run.ps1' status
& 'tools\nd_run.ps1' stop
```

The launcher starts the live-feed writer, read-only API, Streamlit and Next.js.
To run only the writer by itself, use this command in a separate terminal:

```powershell
Set-Location 'D:\Nivesh Dristi\NiveshDristii'
$env:NDR_EXPLORE_DIR = Join-Path $env:LOCALAPPDATA 'NiveshDristi\explore'
python -m niveshdristi data live-refresh --universe nifty50 --limit 50 --out "$env:NDR_EXPLORE_DIR"
```

Stop a standalone writer with Ctrl+C. The API also has its own background quote
refresher for symbols requested through its GET route; the Streamlit panel
reads `live_quotes.json` written by the separate writer. When it is missing or
stale, the panel says **Live feed not running**. Synthetic symbols show no live
panel. Quotes may remain delayed or unavailable while the market is closed.

Other owner commands:

```powershell
& 'tools\nd_run.ps1' update       # requires a clean tree and confirmation
& 'tools\nd_run.ps1' autostart    # confirms before adding a user logon task
& 'tools\nd_run.ps1' autostart -Remove
```

The `update` action runs `pip install -e .` and `npm ci` only after an explicit
prompt, then restarts the stack. `autostart` starts the four-process stack at
logon.

## Ports and checks

| Port | Service | Local URL |
| --- | --- | --- |
| 8000 | GET-only Python API | `http://127.0.0.1:8000/api/funds` |
| 8501 | Streamlit | `http://127.0.0.1:8501` |
| 3000 | Next.js | `http://127.0.0.1:3000` |

`start` checks that these ports are free, prints the Python/Node/npm versions
and interpreter paths, polls each HTTP endpoint for up to 60 seconds, and
reports PASS or FAIL. Output is under `D:\Nivesh Dristi\run_logs` as
`feed.log`, `api.log`, `streamlit.log`, `next.log` and corresponding
`.error.log` files.
On a health failure it prints the last 20 lines of both service logs and
stops the processes it started. `status` checks listeners even after a reboot
or stale PID file; `stop` kills saved process trees and recognizes stack
listeners when their command lines identify this repo. It leaves an unrelated
process alone and names its PID.

## LAN access from a phone

```powershell
& 'tools\nd_run.ps1' start -Lan
# If several network adapters exist, add: -LanAddress '192.168.x.y'
```

The launcher prints the phone URLs. Only use this on a trusted home network.
The API has **no login**. The script does not change Windows Firewall. If
Windows blocks access, review and run this manually from an administrator
PowerShell (replace the network scope if needed):

```powershell
New-NetFirewallRule -DisplayName 'NiveshDristi-LAN' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8000,8501,3000 -Profile Private
```

To return to localhost, stop and start without `-Lan`. Remove a rule you
created when it is no longer needed:

```powershell
& 'tools\nd_run.ps1' stop
& 'tools\nd_run.ps1' start
Remove-NetFirewallRule -DisplayName 'NiveshDristi-LAN'
```

## What the pages can show

| Data | Meaning |
| --- | --- |
| Daily price history, fundamentals and optional company details | Yahoo Finance via yfinance, unverified, possibly delayed; source and fetched-at shown; missing fields remain “not available”. |
| Returns, 52-week position, screeners and sector summaries | Derived from stored daily rows, never exchange-verified live values. |
| Live quote badges and indices | Display-only, possibly delayed; the five-second refresh only runs while a client tab is visible and the market is open. |
| Holdings, Orders, Trades, P&L | Paper/simulated fund ledger; live holdings marks are display-only and never alter ledger values. |
| Promoter/FII/DII split, verified real-time freshness, broker positions | Not available from this setup. |
| Intraday 1D chart from daily history, industry PE and peer comparison | Not available or pending; the daily store cannot supply intraday bars. |

The watchlist reads a local file under the external store. Nothing in the UI
writes to that file yet. `demo_synthetic` stays labelled synthetic.

## Personal holdings (local only)

Use **My Portfolio** in Streamlit or the CLI below to preview and import a
CSV. The importer prints headers, chosen mappings, counts, and unparsed row
numbers; it never prints row contents. Generic exports can provide a mapping
such as `--map symbol=Ticker,quantity=Qty,avg_cost=Average Price`. Imported
portfolios and the content-free history file live under
`%LOCALAPPDATA%\NiveshDristi\user` by default (override with
`NDR_USER_DATA_DIR`). No broker login, order placement, HTTP upload endpoint,
or paper-fund mutation is involved. Keep this directory on the user's device.

```powershell
Set-Location 'D:\Nivesh Dristi\NiveshDristii'
python -m niveshdristi portfolio import 'C:\Users\<you>\Downloads\holdings.csv' --preview
python -m niveshdristi portfolio import 'C:\Users\<you>\Downloads\holdings.csv' --map 'symbol=Ticker,quantity=Qty,avg_cost=Average Price'
python -m niveshdristi portfolio refresh-data --portfolio Default
```

`refresh-data` explicitly fetches third-party daily history into the separate
Explorer store, including `^NSEI`; it tries the `.NS`/`.BO` counterpart after
a failed exchange request and observes the Explorer fetch interval. It does
not change personal holdings or a fund snapshot. The user must run it from a
network-enabled machine. Personal analysis uses only available stored inputs;
empty benchmark weights, missing fundamentals or short price histories remain
`INSUFFICIENT DATA`. Policy and benchmark weights can be edited in Streamlit
and are kept in `analysis_policy.json` next to the local personal files.

The personal dashboard is separate from the simulated **Holdings** screen.
All suggestions are rule explanations, not predictions or investment advice.
Tax values are estimates only and say “verify current rates.”

The normal NSE session is Monday-Friday, 09:15-15:30 IST, excluding exchange
holidays. The refresher reports market state and may not have a complete
future holiday calendar. Outside the session, expect closed/delayed labels,
not a verified real-time claim.

## Troubleshooting

- **Port in use:** run `& 'tools\nd_run.ps1' status`; it prints the PID/name.
  Stop your other service or use `stop` for a process identified as this stack.
- **Empty stock pages:** run `store-yahoo`, inspect failed ticker counts, and
  check `NDR_EXPLORE_DIR`. The stock view shows a fetch command when files are
  absent; a missing or null Yahoo field remains unavailable.
- **Live feed not running:** start `nd data live-refresh` in its own terminal;
  check `live_quotes.json` under the external store and its updated time.
- **Yahoo 429/rate limit:** let the retry/backoff finish; reduce the fetch
  limit or wait before retrying. No data is filled with fabricated values.
- **WinError 10013:** the sandbox or Windows policy may block local sockets.
  Run the services and socket tests from your normal PowerShell; inspect
  firewall/security policy if it persists there.
- **PowerShell blocked scripts:** use `Set-ExecutionPolicy -Scope Process Bypass`
  for that terminal, then retry.
- **node/npm missing:** install a suitable Node.js version and run `npm ci`
  under `web` before `start`.

## Local app lock and motion

The passcode protects the app on this device only; it is not an account or
encryption. Anyone who can access the local user-data directory can remove the
passcode files and reset the lock. To intentionally reset it, stop the web app,
then run `python -m niveshdristi auth reset` in the project environment and
type `RESET` at the prompt. Restart the app and set a new passcode. The files
are stored under `%LOCALAPPDATA%\NiveshDristi\user` by default, or the path in
`NDR_USER_DATA_DIR`.

On first run, pages open passcode setup. **Skip for now** stores a seven-day
preference in the same user directory; Settings or the top bar can reopen
setup later. The lock protects this device's app session, not local files.

In Settings, choose Full, Reduced, or Off under Motion. With no saved browser
choice, the OS `prefers-reduced-motion` setting supplies the initial choice.
Reduced/Off suppress decorative motion; hidden tabs pause animation work.

## Stored analytics refresh

Portfolio Analytics, Time Machine, market mood, and the dividend calendar read
only the external Explorer store. To refresh the configured universe and its
stored ticker data, run the following from a network-enabled PowerShell. The
volatility-index symbol is read from the selected market profile and stored
separately:

```powershell
$env:NDR_EXPLORE_DIR = Join-Path $env:LOCALAPPDATA 'NiveshDristi\explore'
python -m niveshdristi data store-yahoo --universe nifty50
$index = python -c "from niveshdristi.markets.context import default_profile; print(default_profile().volatility_index_symbol)"
python -m niveshdristi data store-yahoo --tickers $index --out "$env:NDR_EXPLORE_DIR"
```

Market mood remains unavailable unless the
store has both that index history and the configured universe's daily changes.
The mood value is `(advancers / stored universe members with a daily change ×
100 + 100 − stored volatility-index historical percentile) / 2`, labelled
“indicator, not a prediction.” The dividend heatmap shows stored event dates;
its annual income estimate is historical and not guaranteed. The rebalance
playground is a what-if and does not write or execute orders.

Do not place API keys or tokens in the launcher, logs, repository or tests.
