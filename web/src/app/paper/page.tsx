"use client";

import { useEffect, useState } from "react";
import { getOverview, type FundOverview } from "@/lib/api";
import { useFundCtx } from "@/app/providers";
import { Shell } from "@/components/shell";
import { formatMoney } from "@/lib/format";
import { Badge, Card, EmptyState, ErrorState, Skeleton, Stat } from "@/components/ui";

export default function PaperPage() {
  const { fund } = useFundCtx();
  const [overview, setOverview] = useState<FundOverview | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!fund) return;
    let active = true;
    getOverview(fund).then((value) => { if (active) { setOverview(value); setError(""); } })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : String(cause)); });
    return () => { active = false; };
  }, [fund, retry]);
  return <Shell>
    <div className="nd-page-heading"><div><h1>Paper fund</h1>
      <p>Recorded portfolio state from the selected local fund snapshot.</p></div>
      <Badge tone="warning">SIMULATED / PAPER</Badge></div>
    {error && <ErrorState message={error} onRetry={() => setRetry((value) => value + 1)} />}
    {!overview && !error && <Card><Skeleton rows={5} /></Card>}
    {overview && <>
      {overview.banner && <div className="nd-state mb-3">{overview.banner}</div>}
      {overview.rates_banner && <div className="nd-state nd-state-error mb-3">{overview.rates_banner}</div>}
      <section className="nd-page-grid">
        <Card className="nd-span-4"><Stat label="Fund value" value={overview.kpis?.fund_value ?? "not available"}
          detail={`As of ${overview.as_of}`} /></Card>
        <Card className="nd-span-4"><Stat label="Cash" value={formatMoney(overview.cash)}
          detail={`${overview.records} recorded sessions`} /></Card>
        <Card className="nd-span-4"><Stat label="Ledger verification"
          value={overview.verify} detail={overview.halted ? `Halted: ${overview.halt_reason ?? "reason unavailable"}` : "Not halted"} /></Card>
        <Card title="Last session" className="nd-span-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <Stat label="Net P&L" value={overview.kpis?.net_pnl_session ?? "not available"} />
            <Stat label="Gross P&L" value={overview.kpis?.gross_pnl_session ?? "not available"} detail="Before fees and slippage" />
          </div>
        </Card>
        <Card title="Attention" className="nd-span-6">
          {overview.needs_attention.length ? overview.needs_attention.map((item, index) =>
            <p key={index} className="border-b border-[var(--border-card)] py-2 last:border-0">{item}</p>) :
            <EmptyState title="No pending attention" detail="No review items are recorded in this snapshot." />}
        </Card>
      </section>
      <p className="mt-4 text-xs text-[var(--text-muted)]">Ledger snapshot as of {overview.as_of} · {overview.market_labels.market_name} · {overview.disclaimer}</p>
    </>}
  </Shell>;
}
