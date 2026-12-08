"use client";

import { useEffect, useState } from "react";
import { getOverview, type FundOverview } from "@/lib/api";
import { useFundCtx } from "@/app/providers";
import { Shell } from "@/components/shell";
import { formatMoney, formatSignedPercent } from "@/lib/format";
import { Badge, Card, EmptyState, ErrorState, PriceChange, Skeleton } from "@/components/ui";

export default function SignalsPage() {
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
    <div className="nd-page-heading"><div><h1>Signals</h1>
      <p>Stored model outputs and evidence labels; not live recommendations.</p></div>
      <Badge tone="warning">UNCALIBRATED MODELS</Badge></div>
    {error && <ErrorState message={error} onRetry={() => setRetry((value) => value + 1)} />}
    {!overview && !error && <Card><Skeleton rows={5} /></Card>}
    {overview && <Card title="Instruments with recorded context">
      {overview.positions_view.length ? overview.positions_view.map((position) =>
        <div key={position.symbol} className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-card)] py-3 last:border-0">
          <div><strong>{position.symbol}</strong>
            <p className="m-0 text-xs text-[var(--text-muted)]">Per-model evidence is on the stock page.</p></div>
          <div className="text-right"><span>{formatMoney(position.last_close)}</span>
            <br /><PriceChange value={position.unrealised_pct}>{formatSignedPercent(position.unrealised_pct)}</PriceChange></div>
        </div>) : <EmptyState title="No recorded signals" detail="The latest fund snapshot has no positions or model outputs." />}
      <p className="mb-0 mt-4 text-xs text-[var(--text-muted)]">Stub model outputs remain labelled as such in the fund limitation codes. Stored values only.</p>
    </Card>}
  </Shell>;
}
