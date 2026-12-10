"use client";

import { ApiErrorBanner } from "@/app/providers";
import { Shell } from "@/components/shell";
import { Badge, Card, EmptyState, ErrorState, Skeleton } from "@/components/ui";
import { usePersonalDashboard } from "@/lib/usePersonalDashboard";
import { formatMoney, formatNumber } from "@/lib/format";
import { RebalancePlayground } from "@/components/portfolio-visuals";

function text(row: Record<string, unknown>, key: string): string {
  const value = row[key];
  return typeof value === "string" || typeof value === "number" ? String(value) : "n/a";
}

export default function RebalancePage() {
  const { data, error, loading, retry } = usePersonalDashboard();
  return <Shell><ApiErrorBanner />
    <div className="nd-page-heading"><div><h1>Smart Rebalance</h1><p>Allocation what-if only. Nothing is executed.</p></div>
      <Badge tone="warning">SUGGESTIONS ONLY</Badge></div>
    {error && <ErrorState message={error} onRetry={retry} />}
    {loading && !data && <Card><Skeleton rows={5} /></Card>}
    {data?.status === "empty" && <EmptyState title="No portfolio to rebalance" detail="Import holdings to see allocation drift." command={data.fix_command} />}
    {data?.status === "ok" && <div className="nd-page-grid">
      <Card title="Asset-class target plan" className="nd-span-12">
      <p>{data.rebalance.status}. Targets come from {data.allocation.target_source}.</p>
      {data.rebalance.class_rows.length ? <div className="nd-table-scroll"><table className="nd-table">
        <thead><tr><th>Asset class</th><th>Current</th><th>Target</th><th>Difference</th><th>Indicative value change</th></tr></thead>
        <tbody>{data.rebalance.class_rows.map((row, index) => <tr key={`${text(row, "label")}-${index}`}>
          <td>{text(row, "label")}</td>
          <td>{row.actual === null ? "n/a" : `${formatNumber(typeof row.actual === "number" ? row.actual : null)}%`}</td>
          <td>{row.target === null ? "n/a" : `${formatNumber(typeof row.target === "number" ? row.target : null)}%`}</td>
          <td>{row.drift_pp === null ? "n/a" : `${formatNumber(typeof row.drift_pp === "number" ? row.drift_pp : null)} pp`}</td>
          <td>{formatMoney(typeof row.value_delta === "number" ? row.value_delta : null)}</td>
        </tr>)}</tbody>
      </table></div> : <EmptyState title="Targets unavailable" detail="Set target classes and prices in local policy data." />}
      <p className="text-sm">Estimated costs: {data.rebalance.estimated_costs === null ? data.rebalance.cost_status : formatMoney(data.rebalance.estimated_costs)}</p>
      <p className="text-xs text-[var(--text-muted)]">This is an indicative class-level what-if; it excludes security selection, taxes, and execution.</p>
      </Card>
      <div className="nd-span-12"><RebalancePlayground data={data} /></div>
    </div>}
  </Shell>;
}
