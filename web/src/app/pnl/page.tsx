"use client";

import { useEffect, useState } from "react";
import { getOverview, getHoldings, type FundOverview, type HoldingsView } from "@/lib/api";
import { useFundCtx } from "@/app/providers";
import { Shell } from "@/components/shell";
import { formatMoney, formatNumber, formatSignedPercent } from "@/lib/format";
import { Badge, Card, DataTable, EmptyState, ErrorState, PriceChange,
  Skeleton, Stat, type DataColumn } from "@/components/ui";

const COLUMNS: DataColumn<HoldingsView["rows"][number]>[] = [
  { key: "symbol", label: "Holding", value: (row) => row.symbol },
  { key: "value", label: "Current value", numeric: true, value: (row) => row.value,
    render: (row) => formatMoney(row.value) },
  { key: "pnl", label: "Unrealised P&L", numeric: true, value: (row) => row.pnl_amount,
    render: (row) => <span><PriceChange value={row.pnl_pct}>{formatSignedPercent(row.pnl_pct)}</PriceChange><br />{formatMoney(row.pnl_amount)}</span> },
  { key: "weight", label: "Portfolio weight", numeric: true, value: (row) => row.weight_pct,
    render: (row) => `${formatNumber(row.weight_pct)}%` },
];

export default function PnlPage() {
  const { fund } = useFundCtx();
  const [overview, setOverview] = useState<FundOverview | null>(null);
  const [holdings, setHoldings] = useState<HoldingsView | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!fund) return;
    let active = true;
    Promise.all([getOverview(fund), getHoldings(fund)]).then(([nextOverview, nextHoldings]) => {
      if (active) { setOverview(nextOverview); setHoldings(nextHoldings); setError(""); }
    }).catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : String(cause)); });
    return () => { active = false; };
  }, [fund, retry]);
  return <Shell>
    <div className="nd-page-heading"><div><h1>Profit &amp; loss</h1>
      <p>Ledger and stored snapshot values; live marks do not change these figures.</p></div>
      <Badge tone="warning">SIMULATED / PAPER</Badge></div>
    {error && <ErrorState message={error} onRetry={() => setRetry((value) => value + 1)} />}
    {(!overview || !holdings) && !error && <Card><Skeleton rows={5} /></Card>}
    {overview && holdings && <>
      <section className="nd-page-grid mb-4">
        <Card className="nd-span-4"><Stat label="Session net P&L"
          value={formatMoney(overview.kpis?.net_pnl_value)} detail={`As of ${overview.as_of}`} /></Card>
        <Card className="nd-span-4"><Stat label="Holdings ledger value"
          value={formatMoney(holdings.total_value)} detail={`As of ${holdings.as_of ?? "n/a"}`} /></Card>
        <Card className="nd-span-4"><Stat label="Gross session P&L"
          value={overview.kpis?.gross_pnl_session ?? "not available"}
          detail="Before costs" /></Card>
      </section>
      <Card title="Position performance">
        {holdings.rows.length ? <DataTable rows={holdings.rows} columns={COLUMNS}
          rowKey={(row) => row.symbol} /> :
          <EmptyState title="No holdings to display" detail="No position-level P&L is available in this snapshot." />}
      </Card>
      <p className="mt-3 text-xs text-[var(--text-muted)]">{overview.disclaimer}</p>
    </>}
  </Shell>;
}
