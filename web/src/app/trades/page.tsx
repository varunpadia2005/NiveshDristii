"use client";

import { useEffect, useState } from "react";
import { getOrders, type OrdersView } from "@/lib/api";
import { useFundCtx } from "@/app/providers";
import { Shell } from "@/components/shell";
import { formatMarketDate, formatMoney, formatNumber } from "@/lib/format";
import { Badge, Card, DataTable, EmptyState, ErrorState, Skeleton, Stat,
  type DataColumn } from "@/components/ui";

type Trade = OrdersView["fills"][number] & { id: string };
const COLUMNS: DataColumn<Trade>[] = [
  { key: "date", label: "Session", value: (row) => row.session_date,
    render: (row) => formatMarketDate(row.session_date) },
  { key: "symbol", label: "Symbol", value: (row) => row.symbol },
  { key: "side", label: "Side", value: (row) => row.side,
    render: (row) => <Badge tone={row.side.toLowerCase() === "buy" ? "positive" : "negative"}>{row.side.toUpperCase()}</Badge> },
  { key: "quantity", label: "Quantity", numeric: true, value: (row) => row.quantity,
    render: (row) => formatNumber(row.quantity) },
  { key: "price", label: "Price", numeric: true, value: (row) => row.price,
    render: (row) => formatMoney(row.price) },
  { key: "fees", label: "Fees", numeric: true, value: (row) => row.fees,
    render: (row) => formatMoney(row.fees) },
  { key: "commission", label: "Commission", numeric: true, value: (row) => row.commission,
    render: (row) => formatMoney(row.commission) },
];

export default function TradesPage() {
  const { fund } = useFundCtx();
  const [orders, setOrders] = useState<OrdersView | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!fund) return;
    let active = true;
    getOrders(fund).then((value) => { if (active) { setOrders(value); setError(""); } })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : String(cause)); });
    return () => { active = false; };
  }, [fund, retry]);
  const rows = (orders?.fills ?? []).map((fill, index) => ({ ...fill, id: `${fill.session_date}-${fill.symbol}-${index}` }));
  return <Shell>
    <div className="nd-page-heading"><div><h1>Trades</h1>
      <p>Fills recorded by the selected paper ledger. No brokerage orders are sent.</p></div>
      <Badge tone="warning">SIMULATED / PAPER</Badge></div>
    {error && <ErrorState message={error} onRetry={() => setRetry((value) => value + 1)} />}
    {!orders && !error && <Card><Skeleton rows={6} /></Card>}
    {orders && <Card title="Recorded trades" action={<Stat label="Fills" value={rows.length} />}>
      {rows.length ? <DataTable rows={rows} columns={COLUMNS} rowKey={(row) => row.id} /> :
        <EmptyState title="No trades recorded" detail="No fills are present in this ledger." />}
    </Card>}
  </Shell>;
}
