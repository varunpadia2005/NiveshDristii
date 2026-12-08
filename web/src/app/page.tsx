"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { getNav, getOverview, type FundOverview, type NavSeries } from "@/lib/api";
import type { ChartBar } from "@/components/PriceChart";
import { useFundCtx } from "@/app/providers";
import { Shell } from "@/components/shell";
import { ApiErrorBanner } from "@/app/providers";
import { formatMoney, formatNumber, formatSignedPercent } from "@/lib/format";
import { Badge, Card, DataTable, EmptyState, ErrorState, PriceChange,
  Skeleton, Stat, type DataColumn } from "@/components/ui";

const PriceChart = dynamic(() => import("@/components/PriceChart"), {
  ssr: false, loading: () => <Skeleton rows={5} />,
});
type Position = FundOverview["positions_view"][number];
const POSITION_COLUMNS: DataColumn<Position>[] = [
  { key: "symbol", label: "Instrument", value: (row) => row.symbol,
    render: (row) => <Link href={`/stock/${encodeURIComponent(row.symbol)}`}
      className="font-semibold text-[var(--text-primary)]">{row.symbol}</Link> },
  { key: "quantity", label: "Quantity", numeric: true, value: (row) => row.quantity,
    render: (row) => formatNumber(row.quantity) },
  { key: "avg", label: "Average cost", numeric: true, value: (row) => row.avg_cost,
    render: (row) => formatMoney(row.avg_cost) },
  { key: "close", label: "Last close", numeric: true, value: (row) => row.last_close,
    render: (row) => formatMoney(row.last_close) },
  { key: "return", label: "Return", numeric: true, value: (row) => row.unrealised_pct,
    render: (row) => <PriceChange value={row.unrealised_pct}>{formatSignedPercent(row.unrealised_pct)}</PriceChange> },
];

export default function DashboardPage() {
  const { fund, marketProfile } = useFundCtx();
  const [overview, setOverview] = useState<FundOverview | null>(null);
  const [nav, setNav] = useState<NavSeries | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!fund) return;
    let active = true;
    Promise.all([getOverview(fund), getNav(fund)]).then(([nextOverview, nextNav]) => {
      if (active) { setOverview(nextOverview); setNav(nextNav); setError(""); }
    }).catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : String(cause)); });
    return () => { active = false; };
  }, [fund]);
  const points = nav?.series ?? [];
  const dailyChange = points.length > 1
    ? (points.at(-1)!.equity / points.at(-2)!.equity - 1) * 100 : null;
  const chartBars: ChartBar[] = points.map((point) => ({ date: point.session, close: point.equity }));
  return <Shell>
    <ApiErrorBanner />
    <div className="nd-page-heading"><div><h1>Portfolio dashboard</h1>
      <p>Selected fund ledger and recorded snapshots.</p></div>
      <Badge tone="warning">EDUCATIONAL RESEARCH</Badge></div>
    {error && <ErrorState message={error} />}
    {!overview && !error && <Card><Skeleton rows={7} /></Card>}
    {overview && <>
      {overview.banner && <div className="nd-state mb-3">{overview.banner}</div>}
      {overview.rates_banner && <div className="nd-state nd-state-error mb-3">{overview.rates_banner}</div>}
      <div className="nd-page-grid mb-4">
        <Card className="nd-span-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <Stat label="Fund value · last close" value={overview.kpis?.fund_value ?? "not available"}
              detail={`Recorded as of ${overview.as_of}`} />
            <div className="text-right"><span className="text-xs text-[var(--text-muted)]">Session change</span>
              <div className="mt-1"><PriceChange value={dailyChange}>{formatSignedPercent(dailyChange)}</PriceChange></div></div>
          </div>
          <p className="mb-0 mt-4 text-xs text-[var(--text-muted)]">{overview.disclaimer}</p>
        </Card>
        <Card className="nd-span-4" title="Data integrity">
          <Stat label="Ledger" value={overview.verify} detail={`${overview.records} recorded sessions`} />
          <p className="mb-0 mt-3 text-sm">{overview.halted ? `Halted · ${overview.halt_reason ?? "reason unavailable"}` : "No halt reported"}</p>
        </Card>
        <Card title="Fund value history" className="nd-span-8">
          {chartBars.length > 1 ? <PriceChart bars={chartBars}
            marketProfile={marketProfile} currencyCode={marketProfile?.currency_code ?? ""}
            dark={typeof document !== "undefined" && document.documentElement.classList.contains("dark")}
            storageKey="nav" ariaLabel="Fund value chart by recorded session" /> :
            <EmptyState title="No NAV series" detail="No fund history is stored for charting."
              command="python -m niveshdristi paper tick" />}
        </Card>
        <Card title="Session summary" className="nd-span-4">
          <div className="grid gap-4">
            <Stat label="Net P&L" value={overview.kpis?.net_pnl_session ?? "not available"} />
            <Stat label="Gross P&L" value={overview.kpis?.gross_pnl_session ?? "not available"} detail="Before fees and slippage" />
            <Stat label="Cash" value={formatMoney(overview.cash)} />
          </div>
        </Card>
      </div>
      <section className="mb-5">
        <div className="nd-page-heading"><div><h2>Positions</h2><p>Snapshot values, not live marks.</p></div></div>
        <Card>{overview.positions_view.length ? <DataTable rows={overview.positions_view}
          columns={POSITION_COLUMNS} rowKey={(row) => row.symbol} /> :
          <EmptyState title="No open positions" detail="The selected fund has no positions in its latest snapshot." />}</Card>
      </section>
      <div className="nd-page-grid mb-5">
        <Card title="My Portfolio" className="nd-span-6">
          <p className="text-sm text-[var(--text-secondary)]">Import a personal holdings file and review private local analytics in Streamlit. Holdings stay on this computer.</p>
          <a href="http://localhost:8501" target="_blank" rel="noreferrer" className="nd-primary-button inline-block no-underline">Open local portfolio app</a>
          <p className="mb-1 mt-3 text-xs text-[var(--text-muted)]">Preview an export first:</p>
          <code>python -m niveshdristi portfolio import &quot;&lt;path-to-your-export.csv&gt;&quot; --preview</code>
        </Card>
        <Card title="External market data" className="nd-span-6">
          <p className="text-sm text-[var(--text-secondary)]">Unverified third-party market data is kept separate from this fund ledger.</p>
          <Link className="nd-primary-button inline-block no-underline" href="/market">Explore market data</Link>
          <p className="mb-0 mt-3 text-xs text-[var(--text-muted)]">Yahoo Finance via yfinance · possibly delayed · not investment advice</p>
        </Card>
      </div>
      <div className="nd-page-grid">
        <Card title="Recent activity" className="nd-span-6">
          {overview.change_feed.length ? overview.change_feed.slice(0, 6).map((item, index) =>
            <p key={index} className="border-b border-[var(--border-card)] py-2 last:border-0">{item.event} · {item.detail}</p>) :
            <EmptyState title="No activity recorded" detail="No recent ledger events are available." />}
        </Card>
        <Card title="Needs attention" className="nd-span-6">
          {overview.needs_attention.length ? overview.needs_attention.map((item, index) =>
            <p key={index} className="border-b border-[var(--border-card)] py-2 last:border-0">{item}</p>) :
            <EmptyState title="Nothing pending" detail="No review items are recorded." />}
        </Card>
      </div>
      <p className="mt-4 text-xs text-[var(--text-muted)]">{overview.market_labels.market_name} · {overview.market_labels.currency_code} · as of {overview.as_of}</p>
    </>}
  </Shell>;
}
