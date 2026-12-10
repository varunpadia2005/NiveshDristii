"use client";

import { useEffect, useState } from "react";
import { getOrders, type OrdersView } from "@/lib/api";
import { useFundCtx } from "@/app/providers";
import { Shell } from "@/components/shell";
import { formatMoney, formatNumber, formatMarketDate } from "@/lib/format";
import { Badge, Card, DataTable, EmptyState, ErrorState, Skeleton, Stat,
  Tabs, type DataColumn } from "@/components/ui";

type Fill = OrdersView["fills"][number] & { rowId: string };
const COLUMNS: DataColumn<Fill>[] = [
  { key: "session", label: "Session", value: (row) => row.session_date,
    render: (row) => formatMarketDate(row.session_date) },
  { key: "symbol", label: "Symbol", value: (row) => row.symbol },
  { key: "side", label: "Side", value: (row) => row.side,
    render: (row) => <Badge tone={row.side.toLowerCase() === "buy" ? "positive" : "negative"}>{row.side.toUpperCase()}</Badge> },
  { key: "quantity", label: "Quantity", numeric: true, value: (row) => row.quantity,
    render: (row) => formatNumber(row.quantity) },
  { key: "price", label: "Fill price", numeric: true, value: (row) => row.price,
    render: (row) => formatMoney(row.price) },
  { key: "fees", label: "Fees", numeric: true, value: (row) => row.fees,
    render: (row) => formatMoney(row.fees) },
  { key: "slippage", label: "Slippage", numeric: true, value: (row) => row.slippage,
    render: (row) => formatMoney(row.slippage) },
  { key: "commission", label: "Commission", numeric: true, value: (row) => row.commission,
    render: (row) => formatMoney(row.commission) },
];

export default function OrdersPage() {
  const { fund } = useFundCtx();
  const [orders, setOrders] = useState<OrdersView | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("Fills");
  const [symbol, setSymbol] = useState("(all)");
  const [side, setSide] = useState("(all)");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!fund) return;
    let active = true;
    getOrders(fund).then((result) => { if (active) { setOrders(result); setError(""); } })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : String(cause)); });
    return () => { active = false; };
  }, [fund, retry]);
  const fills: Fill[] = (orders?.fills ?? []).map((fill, index) => ({ ...fill, rowId: `${fill.session_date}-${fill.symbol}-${index}` }))
    .filter((fill) => (symbol === "(all)" || fill.symbol === symbol)
      && (side === "(all)" || fill.side.toUpperCase() === side));
  const weights = orders?.pending_gated?.weights ?? {};
  const logs = orders?.pending_gated?.log ?? [];
  return <Shell>
    <div className="nd-page-heading"><div><h1>Orders &amp; activity</h1>
      <p>Recorded paper fills and gated requests from the selected ledger.</p></div>
      <Badge tone="warning">PAPER · NO BROKER ORDERS</Badge></div>
    {error && <ErrorState message={error} onRetry={() => setRetry((value) => value + 1)} />}
    {!orders && !error && <Card><Skeleton rows={6} /></Card>}
    {orders && <>
      <div className="nd-page-grid mb-4">
        <Card className="nd-span-4"><Stat label="Recorded fills" value={orders.fills.length} /></Card>
        <Card className="nd-span-4"><Stat label="Pending weight rows" value={Object.keys(weights).length} /></Card>
        <Card className="nd-span-4"><Stat label="Gate records" value={logs.length} detail="Read-only ledger activity" /></Card>
      </div>
      <Tabs items={[{ value: "Fills", label: "Fills" }, { value: "Pending", label: "Pending gate" }]}
        value={tab} onChange={setTab} label="Orders sections" />
      {tab === "Fills" ? <Card className="mt-4" title="Fills">
        <div className="mb-4 flex flex-wrap gap-2">
          <select aria-label="Filter symbol" className="nd-button" value={symbol}
            onChange={(event) => setSymbol(event.target.value)}>
            {["(all)", ...new Set(orders.fills.map((fill) => fill.symbol))].map((value) => <option key={value}>{value}</option>)}
          </select>
          <select aria-label="Filter side" className="nd-button" value={side}
            onChange={(event) => setSide(event.target.value)}>
            {["(all)", "BUY", "SELL"].map((value) => <option key={value}>{value}</option>)}
          </select>
          <span className="self-center text-xs text-[var(--text-muted)]">{fills.length} of {orders.fills.length} rows</span>
        </div>
        {fills.length ? <DataTable rows={fills} columns={COLUMNS} rowKey={(row) => row.rowId} /> :
          <EmptyState title="No matching fills" detail="Clear the filters or inspect the paper ledger." command="python -m niveshdristi paper tick" />}
      </Card> : <div className="nd-page-grid mt-4">
        <Card title="Pending gated weights" className="nd-span-6">
          {Object.keys(weights).length ? Object.entries(weights).map(([ticker, weight]) =>
            <div key={ticker} className="flex justify-between border-b border-[var(--border-card)] py-3 last:border-0">
              <span>{ticker}</span><strong>{formatNumber(weight)}%</strong>
            </div>) : <EmptyState title="No pending gated orders" detail="No pending requests are recorded." />}
        </Card>
        <Card title="Gate history" className="nd-span-6">
          {logs.length ? logs.map((entry, index) => <div key={index} className="border-b border-[var(--border-card)] py-3 last:border-0">
            <strong>{String(entry.gate ?? "Gate")}: {String(entry.outcome ?? "n/a")}</strong>
            <p className="m-0 text-sm text-[var(--text-muted)]">{String(entry.reason ?? "not available")}</p>
          </div>) : <EmptyState title="No gate history" detail="No gate decisions are recorded." />}
        </Card>
      </div>}
    </>}
  </Shell>;
}
