"use client";

import { useState, type FormEvent } from "react";
import { ApiErrorBanner } from "@/app/providers";
import { Shell } from "@/components/shell";
import { Badge, Card, EmptyState, ErrorState, Skeleton } from "@/components/ui";
import { usePersonalDashboard } from "@/lib/usePersonalDashboard";
import { formatMoney, formatNumber } from "@/lib/format";

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export default function StressPage() {
  const [input, setInput] = useState("");
  const [shock, setShock] = useState<number | undefined>();
  const { data, error, loading, retry } = usePersonalDashboard(shock);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = Number(input);
    if (input.trim() && Number.isFinite(parsed) && Math.abs(parsed) <= 100) setShock(parsed);
  };
  return <Shell><ApiErrorBanner />
    <div className="nd-page-heading"><div><h1>Stress Simulator</h1><p>Stored beta-based arithmetic; it is not a forecast.</p></div>
      <Badge tone="warning">WHAT-IF ONLY</Badge></div>
    {error && <ErrorState message={error} onRetry={retry} />}
    {loading && !data && <Card><Skeleton rows={5} /></Card>}
    {data?.status === "empty" && <EmptyState title="No portfolio to stress" detail="Import holdings and store matching benchmark history." command={data.fix_command} />}
    {data?.status === "ok" && <>
      <form className="nd-card mb-4 flex flex-wrap items-end gap-3" onSubmit={submit}>
        <label className="nd-field mb-0">Custom benchmark shock (%)
          <input type="number" min={-100} max={100} step="0.1" value={input}
            onChange={(event) => setInput(event.target.value)} placeholder="-12.5" />
        </label>
        <button className="nd-primary-button" type="submit">Run scenario</button>
        <span className="text-xs text-[var(--text-muted)]">Input is used only for this read-only calculation.</span>
      </form>
      <div className="nd-page-grid">{data.stress.scenarios.map((scenario, index) => {
        const rows = Array.isArray(scenario.holdings) ? scenario.holdings as Array<Record<string, unknown>> : [];
        return <Card key={`${String(scenario.name)}-${index}`} title={String(scenario.name ?? "Scenario")} className="nd-span-6">
          <div className="flex justify-between gap-3"><span>Shock {formatNumber(num(scenario.shock_pct))}%</span>
            <strong>{formatMoney(num(scenario.impact))}</strong></div>
          <p className="text-xs text-[var(--text-muted)]">{String(scenario.status ?? data.stress.label)}</p>
          {rows.length > 0 && <div className="nd-table-scroll"><table className="nd-table">
            <thead><tr><th>Holding</th><th>Shock</th><th>Estimated impact</th></tr></thead>
            <tbody>{rows.map((row, rowIndex) => <tr key={`${String(row.symbol)}-${rowIndex}`}>
              <td>{String(row.symbol ?? "n/a")}</td><td>{formatNumber(num(row.shock_pct))}%</td>
              <td>{formatMoney(num(row.impact))}</td>
            </tr>)}</tbody>
          </table></div>}
        </Card>;
      })}</div>
    </>}
  </Shell>;
}
