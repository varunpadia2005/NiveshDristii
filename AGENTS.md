# Repository working rules

## Boundaries

- Python 3.13; add no runtime dependencies without owner approval.
- Preserve core/ against e529a4a except the approved costs_not_modeled
  line in core/limitations.py. Engine has zero edits. Stop if more are needed.
- Frozen legacy folders under src/niveshdristi: backtest, data, signals,
  indicators, app, api, fundamentals, genai, regime. Do not edit them,
  tools/phase1_gate.py, G15, or existing workflows without explicit approval.
- Never invent market data, company names, rates, holidays or commit SHAs.
  Record provenance for owner files and official sources. Clearly label
  synthetic fixtures and third-party Explorer data.
- Quotes and Explorer must not enter fund, ledger, engine, paper, signals,
  or backtest calculations. Keep all existing UI honesty labels prominent:
  PIPELINE DEMONSTRATIONS ONLY / not evidence of performance,
  COSTS NOT MODELED (US), RATES UNVERIFIED (IN), limitation codes,
  synthetic tags, and third-party/unverified history warnings.

## Git and verification

- Never run git checkout, stash, reset or restore in the real repository.
  The owner's stash@{0} must remain untouched.
- Do not weaken, delete or skip tests. Use deterministic offline tests,
  tmp_path, and no dependence on the owner's local folders.
- RED -> GREEN -> MUTATION; one change per commit. No amend, squash,
  force push, or moving tags. Tags require green CI. Normally commit only
  after a green full gate. MARKETDATA-1X has an owner exception: each
  area may commit after offline tests; owner runs the full gate before merge.
- Capture git status --porcelain --ignored and git stash list before and
  after work. Delete external scratch. Report raw results and NOT RUN
  for unexecuted checks. Never infer CI success from an older report.

## Sandbox limits

Codex has had no usable asyncio/loopback and no outbound network; local
git clone also failed. Build against fake transports and synthetic
fixtures. Owner runs live tasks, socket tests, Playwright and the gate.
Network access is limited to endpoints explicitly authorized by the task.

## Secrets

API keys and tokens only via NDR_QUOTES_API_KEY / NDR_QUOTES_ACCESS_TOKEN,
or a local token file outside the repository named by NDR_QUOTES_TOKEN_FILE.
NDR_QUOTES_PROFILE names a JSON profile outside the repository; it stores
environment variable names, never credential values. Never read .env for
agent work. Never print, commit, log or put real credentials in tests.
Presence reports may say set/not set only (or length when authorized).

## Commands and map

pyproject.toml defines nd = niveshdristi.cli.main:app. Use python -m
niveshdristi --help for CLI commands. CLI code lives in cli/, read-only
view models in services/, the Streamlit fallback in ui/, HTTP dispatch in
webapi/, names parsing in names/, display-only quotes in quotes/ and
third-party history in explore/. Next.js lives in web/.

```powershell
python -m niveshdristi --help
python -m niveshdristi.webapi --fund-base <fund-directory>
Set-Location web
npm ci
npm run dev
npx tsc --noEmit
npm run lint
npm run build
```

Use npm ci; npm install must not modify package-lock.json.

## Full gate: temporary clone only, never the real repository

Follow .github/workflows/ci.yml in a temporary clone with full history.
The workflow performs line-ending normalization, installs pinned dev
dependencies, bootstraps fixtures, creates an external Phase-0 worktree,
warms characterization fixtures and runs the gate. Destructive normalization
commands below are authorized ONLY inside that disposable clone.

```powershell
git config core.autocrlf input
git rm -q --cached -r .
git reset --hard
python -m pip install --upgrade pip
pip install -c constraints/ci-constraints.txt -e ".[dev]"
python tests/create_fixtures.py
git checkout -- tests/fixtures/
# Set $phase0 to a directory outside the clone.
git worktree add $phase0 82f76d8
New-Item -ItemType Directory -Force "$phase0/tools", "$phase0/tests/fixtures"
Copy-Item tools/dump_config.py, tools/compare_backtest.py "$phase0/tools/"
Copy-Item tests/fixtures/prices_reliance_30d.parquet "$phase0/tests/fixtures/"
$env:PYTHONDONTWRITEBYTECODE = '1'
python -m pytest tests/test_characterization.py -q -p no:cacheprovider
# Set $scratch outside the clone.
$env:PYTHONPYCACHEPREFIX = "$scratch/pycache"
python tools/phase1_gate.py --phase0 $phase0
```

The workflow requires G04/G05 to run and GATE: PASS. Its coverage job
uses pytest --cov=niveshdristi --cov-report=term-missing and an XML report
outside the repository. Keep COVERAGE_FILE and pytest --basetemp outside
the repository; use -p no:cacheprovider for direct test runs.

## Before committing

- Verify protected diffs, test results, boundary and redaction mutations.
- Stage explicit paths only; preserve the lockfile and owner's stash.
- Confirm scratch cleanup and no new ignored residue.
- Record what passed, failed and was NOT RUN; do not claim live readiness
  from offline tests.
