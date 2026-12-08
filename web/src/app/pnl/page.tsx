"use client";

import { useEffect, useState } from "react";
import { useFundCtx, ApiErrorBanner } from "@/app/providers";
import { Shell } from "@/components/shell";
import { getOverview, getHoldings, fmtMoney,
  type FundOverview, type HoldingsView } from "@/lib/api";

export default function PnlPage() {
  const { fund } = useFundCtx();
  const [overview, setOverview] = useState<FundOverview | null>(null);
  const [holdings, setHoldings] = useState<HoldingsView | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!fund) return;
    Promise.all([getOverview(fund), getHoldings(fund)])
      .then(([nextOverview, nextHoldings]) => {
        setOverview(nextOverview); setHoldings(nextHoldings);
      }).catch((cause) => setError(String(cause)));
  }, [fund]);
  return <Shell>
    <ApiErrorBanner />
    <h1 className="text-xl font-semibold mb-2">P&amp;L</h1>
    <p className="text-sm mb-4">Paper / simulated, from the ledger and stored
      snapshots. Live quote marks do not change these figures.
      {fund === "demo_synthetic" ? " Synthetic demo fund." : ""}</p>
    {error && <p className="nd-badge-neg">{error}</p>}
    {!overview || !holdings ? <p>Loading...</p> : <>
      <div className="nd-card p-4 mb-4">Session net P&amp;L: {
        overview.kpis ? fmtMoney(overview.kpis.net_pnl_value) : "not available"}
      </div>
      <div className="nd-card p-4 mb-4">Total holdings value: {
        fmtMoney(holdings.total_value)} · as of {holdings.as_of ?? "not available"}
      </div>
      <div className="nd-card p-4">{holdings.rows.length === 0
        ? "No holdings recorded." : holdings.rows.map((row) => <p key={row.symbol}>
          {row.symbol}: {fmtMoney(row.pnl_amount)} unrealised
        </p>)}</div>
    </>}
  </Shell>;
}
