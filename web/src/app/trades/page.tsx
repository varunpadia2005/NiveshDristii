"use client";

import { useEffect, useState } from "react";
import { useFundCtx, ApiErrorBanner } from "@/app/providers";
import { Shell } from "@/components/shell";
import { getOrders, fmtMoney, type OrdersView } from "@/lib/api";

export default function TradesPage() {
  const { fund } = useFundCtx();
  const [data, setData] = useState<OrdersView | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!fund) return;
    getOrders(fund).then(setData).catch((cause) => setError(String(cause)));
  }, [fund]);
  return <Shell>
    <ApiErrorBanner />
    <h1 className="text-xl font-semibold mb-2">Trades</h1>
    <p className="text-sm mb-4">Paper / simulated fills recorded in the fund ledger.
      {fund === "demo_synthetic" ? " Synthetic demo fund." : ""}</p>
    {error && <p className="nd-badge-neg">{error}</p>}
    {!data ? <p>Loading...</p> : data.fills.length === 0
      ? <p>No simulated trades recorded.</p>
      : <div className="nd-card overflow-x-auto"><table className="w-full text-sm">
        <thead><tr>{["Session", "Symbol", "Side", "Quantity", "Price", "Fees"]
          .map((label) => <th key={label} className="text-left p-2">{label}</th>)}</tr></thead>
        <tbody>{data.fills.map((fill, index) => <tr key={index}>
          <td className="p-2">{fill.session_date}</td>
          <td className="p-2">{fill.symbol}</td>
          <td className="p-2">{fill.side}</td>
          <td className="p-2">{fill.quantity ?? "not available"}</td>
          <td className="p-2">{fmtMoney(fill.price)}</td>
          <td className="p-2">{fmtMoney(fill.fees)}</td>
        </tr>)}</tbody>
      </table></div>}
  </Shell>;
}
