"use client";

import { ApiErrorBanner } from "@/app/providers";
import { Shell } from "@/components/shell";
import { Badge, Card, EmptyState, ErrorState, Skeleton } from "@/components/ui";
import { usePersonalDashboard } from "@/lib/usePersonalDashboard";
import { formatMoney, formatNumber } from "@/lib/format";

function numeric(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export default function TaxPage() {
  const { data, error, loading, retry } = usePersonalDashboard();
  return <Shell><ApiErrorBanner />
    <div className="nd-page-heading"><div><h1>Tax Harvest (LTCG)</h1><p>Holding-period and rate estimates from local imported dates and policy.</p></div>
      <Badge tone="warning">VERIFY CURRENT RATES</Badge></div>
    {error && <ErrorState message={error} onRetry={retry} />}
    {loading && !data && <Card><Skeleton rows={5} /></Card>}
    {data?.status === "empty" && <EmptyState title="No portfolio tax rows" detail="Import holdings with acquisition dates to calculate holding periods." command={data.fix_command} />}
    {data?.status === "ok" && <Card title={`As of ${data.tax.as_of}`}>
      <p>{data.tax.label}. Holding-period threshold: {formatNumber(data.tax.holding_period_days)} days.</p>
      {data.tax.holdings.length ? <div className="nd-table-scroll"><table className="nd-table">
        <thead><tr><th>Holding</th><th>Days held</th><th>Term</th><th>Unrealized gain/loss</th><th>Harvest candidate</th><th>Estimated tax effect</th><th>Note</th></tr></thead>
        <tbody>{data.tax.holdings.map((row, index) => <tr key={`${String(row.symbol)}-${index}`}>
          <td>{String(row.symbol ?? "n/a")}</td><td>{formatNumber(numeric(row.holding_days))}</td>
          <td>{String(row.term ?? "n/a")}</td><td>{formatMoney(numeric(row.gain))}</td>
          <td>{row.candidate_loss === true ? "Review loss" : row.candidate_loss === false ? "No loss" : "n/a"}</td>
          <td>{formatMoney(numeric(row.estimated_tax_effect))}</td><td>{String(row.status ?? "n/a")}</td>
        </tr>)}</tbody>
      </table></div> : <EmptyState title="No dated holdings" detail="Purchase dates were not provided; tax estimates stay unavailable." />}
      <p className="text-xs text-[var(--text-muted)]">Tax rates are configurable local assumptions. Verify current rates; this is not tax advice.</p>
    </Card>}
  </Shell>;
}
