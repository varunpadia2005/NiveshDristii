"use client";

import { useEffect, useState } from "react";
import { getHoldings, type HoldingsView } from "@/lib/api";
import { useFundCtx } from "@/app/providers";
import { Shell } from "@/components/shell";
import { useLiveQuotes } from "@/lib/useLiveQuotes";
import { formatMoney, formatNumber, formatSignedPercent } from "@/lib/format";
import { Badge, Card, DataTable, EmptyState, ErrorState, PriceChange,
  Skeleton, Stat, type DataColumn } from "@/components/ui";

type Holding = HoldingsView["rows"][number] & { livePrice?: number | null };
const COLUMNS: DataColumn<Holding>[] = [
  { key: "symbol", label: "Holding", value: (row) => row.symbol,
    render: (row) => <span><strong>{row.symbol}</strong><small className="ml-2 text-[var(--text-muted)]">{/^SYN\d+$/.test(row.symbol) ? "SYNTHETIC DEMO" : ""}</small></span> },
  { key: "quantity", label: "Quantity", numeric: true, value: (row) => row.quantity,
    render: (row) => formatNumber(row.quantity) },
  { key: "avg_cost", label: "Average cost", numeric: true, value: (row) => row.avg_cost,
    render: (row) => formatMoney(row.avg_cost) },
  { key: "last_close", label: "Last close", numeric: true, value: (row) => row.last_close,
    render: (row) => formatMoney(row.last_close) },
  { key: "value", label: "Ledger value", numeric: true, value: (row) => row.value,
    render: (row) => formatMoney(row.value) },
  { key: "pnl", label: "Unrealised P&L", numeric: true, value: (row) => row.pnl_amount,
    render: (row) => <span><PriceChange value={row.pnl_pct}>{formatSignedPercent(row.pnl_pct)}</PriceChange><br />{formatMoney(row.pnl_amount)}</span> },
  { key: "weight", label: "Weight", numeric: true, value: (row) => row.weight_pct,
    render: (row) => <span className="nd-weight-cell">
      <span className="nd-weight-track"><i style={{ width: `${Math.max(0, Math.min(100, row.weight_pct ?? 0))}%` }} /></span>
      {formatNumber(row.weight_pct)}%
    </span> },
  { key: "live", label: "Live mark (display only)", numeric: true,
    value: (row) => row.livePrice, render: (row) => row.livePrice == null
      ? <Badge tone="warning">n/a</Badge> : formatMoney(row.livePrice) },
];

export default function HoldingsPage() {
  const { fund } = useFundCtx();
  const [holdings, setHoldings] = useState<HoldingsView | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!fund) return;
    let active = true;
    getHoldings(fund).then((result) => { if (active) { setHoldings(result); setError(""); } })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : String(cause)); });
    return () => { active = false; };
  }, [fund, retry]);
  const quotes = useLiveQuotes((holdings?.rows ?? []).slice(0, 50).map((row) => row.symbol));
  const rows = (holdings?.rows ?? []).map((row) => ({ ...row,
    livePrice: quotes.data?.quotes.find((quote) => quote.symbol === row.symbol)?.last ?? null }));
  return <Shell>
    <div className="nd-page-heading"><div><h1>Holdings</h1>
      <p>Ledger values remain historical; live marks are display only.</p></div>
      <Badge tone="warning">SIMULATED / PAPER</Badge></div>
    {error && <ErrorState message={error} onRetry={() => setRetry((value) => value + 1)} />}
    {!holdings && !error && <Card><Skeleton rows={7} /></Card>}
    {holdings && <>
      <section className="nd-page-grid mb-4">
        <Card className="nd-span-4"><Stat label="Ledger total" value={formatMoney(holdings.total_value)} detail={`As of ${holdings.as_of ?? "n/a"}`} /></Card>
        <Card className="nd-span-4"><Stat label="Positions" value={holdings.rows.length} /></Card>
        <Card className="nd-span-4"><Stat label="Live quote snapshot" value={quotes.data?.freshness_label ?? "not available"} detail="Does not update fund calculations" /></Card>
      </section>
      <Card title="Positions">
        {rows.length ? <DataTable rows={rows} columns={COLUMNS} rowKey={(row) => row.symbol} /> :
          <EmptyState title="No holdings recorded" detail="The selected paper ledger has no open holdings." />}
        <p className="mb-0 mt-3 text-xs text-[var(--text-muted)]">{quotes.data?.source ?? "Live marks not available"}</p>
      </Card>
    </>}
  </Shell>;
}
