"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { AllocationDonut, Drawer, PortfolioCompareChart, PortfolioKpi, ScoreRing, WeightBars } from "@/components/portfolio";
import { CountUp, GoalMilestoneConfetti } from "@/components/motion";
import { Badge, Card, EmptyState, ErrorState, PriceChange, Skeleton, Sparkline } from "@/components/ui";
import { ApiError, getPersonalDashboard, type PersonalDashboard } from "@/lib/api";
import { formatMarketDate, formatMoney, formatNumber, formatSignedPercent } from "@/lib/format";
import { Shell } from "@/components/shell";
import { ApiErrorBanner } from "@/app/providers";

const RANGES = ["1D", "1W", "1M", "3M", "1Y", "3Y", "ALL"] as const;
type Range = typeof RANGES[number];

function ago(seconds: number | null): string {
  if (seconds === null) return "age unavailable";
  return `updated ${formatNumber(seconds)}s ago`;
}

function objectText(value: unknown): string {
  return typeof value === "string" || typeof value === "number" ? String(value) : "n/a";
}

export default function DashboardPage() {
  const [data, setData] = useState<PersonalDashboard | null>(null);
  const [selected, setSelected] = useState("");
  const [range, setRange] = useState<Range>("1Y");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [reviewSymbol, setReviewSymbol] = useState("");
  const load = useCallback((portfolio = selected) => {
    const controller = new AbortController();
    setBusy(true);
    getPersonalDashboard(portfolio || undefined, controller.signal).then((result) => {
      setData(result);
      if (!portfolio && result.portfolio.name) {
        setSelected(result.portfolio.name);
        localStorage.setItem("nd-personal-portfolio", result.portfolio.name);
      }
      setError("");
    }).catch((cause: unknown) => {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      setData(null);
      setError(cause instanceof ApiError
        ? `${cause.error}${cause.hint ? `. ${cause.hint}` : ""}`
        : cause instanceof Error ? cause.message : String(cause));
    }).finally(() => setBusy(false));
    return () => controller.abort();
  }, [selected]);

  useEffect(() => load(), [load]);
  const perf = data?.performance;
  const chartRows = useMemo(() => {
    if (!perf) return [];
    if (range === "1D") return perf.intraday_1d.series.map((row) => ({
      date: row.timestamp, portfolio: row.portfolio, benchmark: row.benchmark,
    }));
    const all = perf.daily.map((row, index) => ({
      date: row.date, portfolio: row.value, benchmark: perf.benchmark[index]?.value ?? null,
    }));
    const days: Record<Exclude<Range, "1D" | "ALL">, number> = {
      "1W": 7, "1M": 31, "3M": 93, "1Y": 366, "3Y": 1096,
    };
    if (range === "ALL" || !all.length) return all;
    const cutoff = new Date(all.at(-1)!.date).getTime() - days[range] * 86400000;
    return all.filter((row) => new Date(row.date).getTime() >= cutoff);
  }, [perf, range]);
  const portfolioValues = chartRows.map((row) => row.portfolio);
  const benchmarkValues = chartRows.map((row) => row.benchmark);
  const changePct = data?.kpis.total_value && data.kpis.today_change !== null
    ? data.kpis.today_change / (data.kpis.total_value - data.kpis.today_change) * 100 : null;
  const reviewRow = data?.holdings.find((row) => row.symbol === reviewSymbol);
  const reviewActions = data?.analysis.actions.filter((row) => row.symbol === reviewSymbol) ?? [];
  const reviewTriggers = data?.analysis.triggers.filter((row) => row.symbol === reviewSymbol) ?? [];
  const reviewTax = data?.tax.holdings.find((row) => row.symbol === reviewSymbol);
  const openReview = (symbol: string) => {
    const source = document.getElementById(`holding-${encodeURIComponent(symbol)}`);
    const viewDocument = document as Document & { startViewTransition?: (update: () => void) => unknown };
    if (!source || !viewDocument.startViewTransition) { setReviewSymbol(symbol); return; }
    source.style.viewTransitionName = "holding-review";
    viewDocument.startViewTransition(() => {
      source.style.viewTransitionName = "none";
      setReviewSymbol(symbol);
    });
  };

  return <Shell>
    <ApiErrorBanner />
    <div className="nd-page-heading">
      <div><h1>My Portfolio</h1><p>Private, local analysis from imported holdings and stored data.</p></div>
      <div className="flex flex-wrap items-center gap-2">
        {data?.portfolios.length ? <label className="text-sm">Portfolio{" "}
          <select className="nd-button ml-2" value={selected || data.portfolio.name || ""}
            onChange={(event) => {
              setSelected(event.target.value);
              localStorage.setItem("nd-personal-portfolio", event.target.value);
            }}>
            {data.portfolios.map((name) => <option key={name}>{name}</option>)}
          </select>
        </label> : null}
        <button className="nd-button inline-flex items-center gap-2" onClick={() => load()} type="button">
          <RefreshCw size={15} aria-hidden="true" /> Refresh
        </button>
      </div>
    </div>
    {error && <ErrorState message={error} onRetry={() => load()} />}
    {busy && !data && <Card><Skeleton rows={8} /></Card>}
    {data && data.status === "not_found" && <EmptyState title="Portfolio unavailable"
      detail={String((data as unknown as { reason?: string }).reason ?? "Select an imported local portfolio.")}
      command={data.fix_command} />}
    {data && data.status === "empty" && <EmptyState title="No personal holdings imported"
      detail="The personal portfolio store is empty. Import a file locally; no sample holdings are shown."
      command={data.fix_command} />}
    {data?.status === "ok" && <>
      <div className="nd-portfolio-meta">
        <span><strong>{data.portfolio.name}</strong>{data.portfolio.source_file ? ` · ${data.portfolio.source_file}` : " · imported file unavailable"}</span>
        <span>{data.portfolio.imported_at ? `Imported ${formatMarketDate(data.portfolio.imported_at)}` : "Import time unavailable"} · {data.portfolio.row_count} rows</span>
        <Badge tone={data.portfolio.freshness === "LIVE" ? "positive" : "warning"}>{data.portfolio.freshness}</Badge>
        <span>{ago(data.portfolio.updated_seconds_ago)}</span>
      </div>
      <div className="nd-portfolio-kpi-grid">
        <PortfolioKpi title="Total Portfolio Value" tone="blue"
          value={<CountUp value={data.kpis.total_value} format={formatMoney} fallback="not available" />}
          detail={data.kpis.total_value_reason ?? "All values from stored or manual prices"}>
          <div className="mt-2 flex flex-wrap gap-4 text-xs">
            <span>Today <PriceChange value={data.kpis.today_change}>{formatMoney(data.kpis.today_change)}</PriceChange></span>
            <span><PriceChange value={changePct}>{formatSignedPercent(changePct)}</PriceChange></span>
            <span>Since cost {formatSignedPercent(data.kpis.cost_return_pct)}</span>
          </div>
        </PortfolioKpi>
        <PortfolioKpi title="Available Cash" tone="green" value={<CountUp value={data.kpis.cash_balance} format={formatMoney} fallback="not available" />}
          detail={data.kpis.cash_balance === null ? "Set cash_balance in local settings to include it." : "Local setting"} />
        <PortfolioKpi title="Projected Annual Income" tone="purple"
          value={<CountUp value={data.kpis.projected_annual_income} format={formatMoney} fallback="not available" />}
          detail={`${data.kpis.dividend_status} · average yield ${formatSignedPercent(data.kpis.average_yield_pct)}`} />
        <PortfolioKpi title="Health Score" tone="teal" value={<ScoreRing score={data.health.score}
          label={data.health.label} size={82} />} detail={data.health.formula ?? data.health.status} />
      </div>
      <div className="nd-dashboard-grid mt-4">
        <GoalMilestoneConfetti goals={data.goals} />
        <Card title="Portfolio Health & Risk">
          <ScoreRing score={data.health.score} label={data.health.label} />
          <p className="mt-3 text-sm">Diversification formula: {data.health.formula ?? "n/a"}</p>
          <div className="nd-metric-list">
            <span>Annual volatility <strong>{formatSignedPercent(data.health.volatility_annual_pct)}</strong></span>
            <span>Sharpe <strong>{formatNumber(data.health.sharpe)}</strong></span>
            <span>Beta vs {data.benchmark_symbol} <strong>{formatNumber(data.health.beta)}</strong></span>
            <span>Maximum drawdown <strong>{formatSignedPercent(data.health.drawdown_pct)}</strong></span>
          </div>
          <p className="text-xs text-[var(--text-muted)]">{data.health.status}; Sharpe uses the local policy risk-free rate.</p>
        </Card>
        <Card title="Cumulative Performance vs Benchmark" className="nd-dashboard-span-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1" role="group" aria-label="Performance range">
              {RANGES.map((item) => <button type="button" key={item}
                className={`nd-filter-chip ${range === item ? "is-active" : ""}`}
                aria-pressed={range === item} onClick={() => setRange(item)}>{item}</button>)}
            </div>
            <span className="text-xs text-[var(--text-muted)]">{perf?.label ?? "INSUFFICIENT DATA"}</span>
          </div>
          <div className="nd-chart-legend"><span>● Portfolio</span><span>● {data.benchmark_symbol}</span></div>
          <PortfolioCompareChart portfolio={portfolioValues} benchmark={benchmarkValues}
            label={range === "1D" ? perf?.intraday_1d.label ?? "1D performance" : perf?.reason ?? "Performance"} />
          <p className="text-xs text-[var(--text-muted)]">Returns rebased to 100. Current-holdings backcast, not actual returns. {range === "1D" ? "Intraday data is stored-only." : "Stored daily data; cash excluded."}</p>
        </Card>
        <Card title="Goals & Milestones">
          {data.goals.length ? <div className="grid gap-4">{data.goals.map((goal, index) => {
            const name = objectText(goal.name);
            const progress = typeof goal.progress_pct === "number" ? goal.progress_pct : null;
            return <div key={`${name}-${index}`}>
              <div className="flex justify-between gap-2 text-sm"><strong>{name}</strong>
                <span>{progress === null ? "n/a" : `${formatNumber(progress)}%`}</span></div>
              <div className="nd-goal-track"><span style={{ width: `${Math.max(0, Math.min(progress ?? 0, 100))}%` }} /></div>
              <p className="text-xs text-[var(--text-muted)]">{objectText(goal.status)} · {objectText(goal.formula)}</p>
            </div>;
          })}</div> : <EmptyState title="No goals configured"
            detail="Goals are read from the local goals file."
            command={'$user = if ($env:NDR_USER_DATA_DIR) { $env:NDR_USER_DATA_DIR } else { Join-Path $env:LOCALAPPDATA \'NiveshDristi\\user\' }; notepad (Join-Path $user \'goals.json\')'} />}
        </Card>
        <Card title="Asset Allocation vs Target">
          <div className="nd-allocation-layout">
            <AllocationDonut label="Asset allocation" rows={data.allocation.classes.flatMap((row) =>
              row.actual === null ? [] : [{ label: row.label, value: row.actual }])} />
            <WeightBars rows={data.allocation.classes.map((row) => ({
              label: row.label, actual: row.actual, target: row.target,
            }))} />
          </div>
          <p className="text-xs text-[var(--text-muted)]">Targets are local user assumptions: {data.allocation.target_source}</p>
          {data.allocation.unmapped.length > 0 && <div className="nd-state mt-3">
            <strong>Unmapped holdings</strong><p>{data.allocation.unmapped.join(", ")}</p><code>{data.allocation.fix_command}</code>
          </div>}
          {data.allocation.largest_drift && <p className="text-sm">Largest drift: {objectText(data.allocation.largest_drift.label)} · {formatSignedPercent(typeof data.allocation.largest_drift.drift_pp === "number" ? data.allocation.largest_drift.drift_pp : null)} pp</p>}
        </Card>
        <Card title="Insights · rule-based">
          {data.insights.length ? <div className="grid gap-3">{data.insights.map((item, index) => <article className="nd-insight-card" key={`${objectText(item.rule_id)}-${index}`}>
            <Badge tone={item.severity === "warning" ? "warning" : "neutral"}>{objectText(item.severity)}</Badge>
            <strong>{objectText(item.title)}</strong><p>{objectText(item.reason)}</p>
            <details><summary>{objectText(item.rule_id)} · inputs and threshold</summary>
              <pre className="nd-command">{JSON.stringify(item.inputs ?? {}, null, 2)}</pre></details>
            <span className="text-xs text-[var(--text-muted)]">No language model or external service is used.</span>
          </article>)}</div> : <EmptyState title="No rule triggers" detail="No configured insight rules have fired." />}
        </Card>
        <Card title="Dividend estimate · next 12 months">
          <p className="text-sm">{data.dividends.label}</p>
          <div className="nd-dividend-bars" aria-label="Monthly dividend estimate">
            {data.dividends.months.map((month) => <div key={month.month} title={`${month.month}: ${formatMoney(month.estimate)}`}>
              <span style={{ height: `${Math.max(2, Math.min(100, (month.estimate ?? 0) / Math.max(1, ...data.dividends.months.map((item) => item.estimate ?? 0)) * 100))}%` }} />
              <small>{new Intl.DateTimeFormat("en", { month: "short" }).format(new Date(2020, month.month - 1, 1))}</small>
            </div>)}
          </div>
          <p className="text-xs">Next stored payout: {data.dividends.next_payouts[0]
            ? `${data.dividends.next_payouts[0].symbol} · ${data.dividends.next_payouts[0].date}` : "n/a; no stored date"}</p>
          {data.dividends.annual_estimate === null && <code>{data.dividends.fix_command}</code>}
        </Card>
        <Card title={`Current Holdings (${data.holdings.filter((row) => row.quantity !== null).length} assets)`} className="nd-dashboard-span-2">
          {data.holdings.length ? <div className="nd-table-scroll"><table className="nd-table">
            <thead><tr>{["Asset", "Allocation", "Shares", "Average cost", "Price", "Value", "Return", "Trend", "Source", "Review"].map((label) => <th key={label}>{label}</th>)}</tr></thead>
            <tbody>{data.holdings.map((row) => <tr key={row.symbol} id={`holding-${encodeURIComponent(row.symbol)}`}
              className={reviewSymbol === row.symbol ? "nd-review-source" : ""}>
              <td><span className="nd-letter-avatar" aria-hidden="true">{row.symbol.slice(0, 1)}</span>{" "}
                <strong>{row.name ?? row.symbol}</strong><br /><small>{row.symbol}</small></td>
              <td>{row.weight_pct === null ? "n/a" : `${formatNumber(row.weight_pct)}%`}</td>
              <td>{formatNumber(row.quantity)}</td><td>{formatMoney(row.avg_cost)}</td><td>{formatMoney(row.price)}</td>
              <td>{formatMoney(row.value)}</td><td><PriceChange value={row.gain_pct}>{formatMoney(row.gain)} · {formatSignedPercent(row.gain_pct)}</PriceChange></td>
              <td><Sparkline values={row.sparkline} label={`${row.symbol} stored price trend`} /></td>
              <td><Badge tone={row.freshness === "LIVE" ? "positive" : "warning"}>{row.freshness}</Badge>
                <div className="text-xs">{row.price_source}{row.manual_price_age_days !== null ? ` · ${row.manual_price_age_days}d old` : ""}</div>
                {row.as_of && <small>{formatMarketDate(row.as_of)}</small>}</td>
              <td><button type="button" className="nd-button" onClick={() => openReview(row.symbol)}>Review</button>
                <details><summary aria-label={`More details for ${row.symbol}`}>···</summary>
                  <p>{row.asset_class ?? "Unmapped class"} · {row.asset_class_reason ?? "no mapping reason"}</p>
                  <p>{row.source}</p></details></td>
            </tr>)}</tbody>
          </table></div> : <EmptyState title="No priced holdings" detail="Import holdings and store prices to populate this table." command={data.fix_command} />}
        </Card>
      </div>
      <div className="mt-4 flex flex-wrap gap-3 text-sm">
        <Link className="nd-primary-button no-underline" href="/rebalance">View rebalance plan</Link>
        <Link className="nd-button no-underline" href="/stress">Stress test</Link>
        <Link className="nd-button no-underline" href="/dividends">Dividend calendar</Link>
      </div>
      <p className="mt-4 text-xs text-[var(--text-muted)]">Source: {data.source}. Yahoo Finance data is unverified and possibly delayed. Missing values are not estimated.</p>
      <Drawer title={`Review ${reviewSymbol}`} open={Boolean(reviewRow)} onClose={() => setReviewSymbol("")} shared>
        {reviewRow && <>
          <p>{reviewRow.name ?? reviewRow.symbol} · {reviewRow.symbol}</p>
          <p>Value {formatMoney(reviewRow.value)} · gain/loss {formatMoney(reviewRow.gain)} ({formatSignedPercent(reviewRow.gain_pct)})</p>
          <h3 className="font-semibold">Rule actions</h3>
          {reviewActions.length ? reviewActions.map((item, index) => <p key={index}>{objectText(item.action)} · {objectText(item.reason)}</p>) : <p>No action rule fired for this holding.</p>}
          <h3 className="font-semibold">User triggers</h3>
          {reviewTriggers.length ? reviewTriggers.map((item, index) => <pre key={index} className="nd-command">{JSON.stringify(item, null, 2)}</pre>) : <p>No crossed user trigger for this holding.</p>}
          <h3 className="font-semibold">Tax note</h3>
          <p>{reviewTax ? `${objectText(reviewTax.term)} · ${objectText(reviewTax.status)}` : "n/a, import purchase dates"}</p>
          <h3 className="font-semibold">Swap candidates</h3>
          <p>{data.analysis.swap_candidates.length ? "Configured candidates are ranked by current weight in local policy." : "n/a; no candidates configured in local policy."}</p>
        </>}
      </Drawer>
    </>}
  </Shell>;
}
