"use client";

import { useEffect, useState } from "react";
import { getNamesStatus, getOverview, type FundOverview } from "@/lib/api";
import { useFundCtx } from "@/app/providers";
import { Shell } from "@/components/shell";
import { Badge, Card, EmptyState, ErrorState, Skeleton } from "@/components/ui";

const GUIDE = [
  ["Dashboard", "Recorded fund value, positions, status and activity"],
  ["Market", "Stored market movers, index quotes and sector returns"],
  ["Screener", "Filter the stored universe; missing fields remain n/a"],
  ["Explorer", "Company search, third-party daily history and fundamentals"],
  ["Stock", "Quote, company tabs and any separate fund context"],
  ["Watchlist", "Fund symbols and the local external watchlist"],
  ["Paper views", "Simulated ledger, fills, holdings and P&L"],
];
type NamesStatus = Awaited<ReturnType<typeof getNamesStatus>>;

export default function SettingsPage() {
  const { fund } = useFundCtx();
  const [overview, setOverview] = useState<FundOverview | null>(null);
  const [overviewError, setOverviewError] = useState("");
  const [names, setNames] = useState<NamesStatus | null>(null);
  const [namesError, setNamesError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    if (fund) getOverview(fund).then((value) => {
      if (active) { setOverview(value); setOverviewError(""); }
    }).catch((cause: unknown) => {
      if (active) setOverviewError(cause instanceof Error ? cause.message : String(cause));
    });
    getNamesStatus().then((value) => {
      if (active) { setNames(value); setNamesError(""); }
    }).catch((cause: unknown) => {
      if (active) setNamesError(cause instanceof Error ? cause.message : String(cause));
    });
    return () => { active = false; };
  }, [fund, retry]);
  return <Shell>
    <div className="nd-page-heading"><div><h1>Settings &amp; about</h1>
      <p>Data provenance, limitations and local workflow.</p></div>
      <Badge>READ ONLY</Badge></div>
    {overviewError && <ErrorState message={`Fund overview unavailable: ${overviewError}`}
      onRetry={() => setRetry((value) => value + 1)} />}
    {overview?.banner && <div className="nd-state mb-3">{overview.banner}</div>}
    {overview?.rates_banner && <div className="nd-state nd-state-error mb-3">{overview.rates_banner}</div>}
    <div className="nd-page-grid">
      <Card title="Data rules" className="nd-span-6">
        <p>Fund numbers come from the selected ledger and stored snapshot frames. External Explorer data is separate and never changes fund calculations.</p>
        <p className="mb-0">The HTTP API is read-only. Personal holdings stay in the local Streamlit app and are not exposed through the web API.</p>
      </Card>
      <Card title="Company-name provenance" className="nd-span-6">
        {namesError ? <ErrorState message={`Name status unavailable: ${namesError}`}
          onRetry={() => setRetry((value) => value + 1)} /> : !names ? <Skeleton rows={3} /> : names.stored ? <>
          <p>{names.meta?.merged_total ?? 0} names · retrieved {names.meta?.retrieved_at ?? "not available"}</p>
          <div className="grid gap-2">{Object.entries(names.meta?.sources ?? {}).map(([source, details]) =>
            <p key={source} className="m-0 text-sm">{source} · {details.rows ?? 0} rows · {details.url ?? "source URL not available"}</p>)}</div>
        </> : <EmptyState title="No local name index"
          detail={names.hint ?? "Refresh company names before using company search."}
          command="python -m niveshdristi data names refresh" />}
      </Card>
      <Card title="Synthetic demo data" className="nd-span-6">
        <p className="mb-0">Synthetic tickers are labelled as demonstrations and do not identify real companies.</p>
      </Card>
      <Card title="Page guide" className="nd-span-6">
        {GUIDE.map(([page, explanation]) => <div key={page}
          className="border-b border-[var(--border-card)] py-2 last:border-0">
          <strong>{page}</strong><p className="m-0 text-sm text-[var(--text-muted)]">{explanation}</p>
        </div>)}
      </Card>
    </div>
  </Shell>;
}
