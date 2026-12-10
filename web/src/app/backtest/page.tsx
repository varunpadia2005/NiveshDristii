"use client";

import { useEffect, useState } from "react";
import { getOverview, type FundOverview } from "@/lib/api";
import { useFundCtx } from "@/app/providers";
import { Shell } from "@/components/shell";
import { Badge, Card, EmptyState, ErrorState, Skeleton } from "@/components/ui";

export default function BacktestPage() {
  const { fund } = useFundCtx();
  const [overview, setOverview] = useState<FundOverview | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!fund) return;
    let active = true;
    getOverview(fund).then((value) => {
      if (active) { setOverview(value); setError(""); }
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : String(cause));
    });
    return () => { active = false; };
  }, [fund, retry]);
  return <Shell>
    <div className="nd-page-heading"><div><h1>Backtest Lab</h1>
      <p>Recorded runs over stored snapshots; the web app does not start a run.</p></div>
      <Badge tone="warning">PIPELINE DEMONSTRATION ONLY</Badge></div>
    {error && <ErrorState message={error} onRetry={() => setRetry((value) => value + 1)} />}
    {!overview && !error && <Card><Skeleton rows={4} /></Card>}
    <div className="nd-page-grid">
      <Card title="Run locally" className="nd-span-8">
        <p>Use the CLI to create a recorded run for the selected fund, then reload this page. Verdicts and limitations come from that stored run; they are not evidence of performance.</p>
        <pre className="nd-command">nd backtest run {fund ?? "&lt;fund-id&gt;"}</pre>
      </Card>
      <Card title="Stored limitations" className="nd-span-4">
        {overview ? (overview.limitation_codes?.length
          ? overview.limitation_codes.map((code) => <Badge key={code}>{code}</Badge>)
          : <EmptyState title="No limitation codes" detail="No codes are present in this snapshot." />)
          : <p className="text-sm text-[var(--text-muted)]">Not available.</p>}
      </Card>
    </div>
  </Shell>;
}
