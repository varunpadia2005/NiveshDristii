"use client";

import { ApiErrorBanner } from "@/app/providers";
import { Shell } from "@/components/shell";
import { Card, EmptyState, ErrorState, Skeleton } from "@/components/ui";
import { usePersonalDashboard } from "@/lib/usePersonalDashboard";
import { formatMarketDate, formatMoney, formatNumber } from "@/lib/format";
import { GoalFanChart } from "@/components/motion";

function amount(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export default function GoalsPage() {
  const { data, error, loading, retry } = usePersonalDashboard();
  return <Shell><ApiErrorBanner />
    <div className="nd-page-heading"><div><h1>Goals & Milestones</h1><p>Progress and projections use only your stated inputs.</p></div></div>
    {error && <ErrorState message={error} onRetry={retry} />}
    {loading && !data && <Card><Skeleton rows={5} /></Card>}
    {data?.status === "empty" && <EmptyState title="No portfolio imported" detail="Import holdings to link goals to portfolio value." command={data.fix_command} />}
    {data?.status === "ok" && <>
      {data.goals.length ? <div className="nd-page-grid">
      {data.goals.map((goal, index) => {
        const progress = amount(goal.progress_pct);
        return <Card key={`${String(goal.name)}-${index}`} title={String(goal.name ?? "Unnamed goal")} className="nd-span-6">
          <div className="flex flex-wrap justify-between gap-3">
            <span>Current linked value <strong>{formatMoney(amount(goal.linked_value))}</strong></span>
            <span>Target <strong>{formatMoney(amount(goal.target_amount))}</strong></span>
          </div>
          <div className="nd-goal-track"><span style={{ width: `${Math.max(0, Math.min(progress ?? 0, 100))}%` }} /></div>
          <p>{progress === null ? "Progress: n/a" : `Progress: ${formatNumber(progress)}%`} · {String(goal.status)}</p>
          <p>Target date: {formatMarketDate(typeof goal.target_date === "string" ? goal.target_date : null, undefined, false)}</p>
          <p>Assumed annual return: {formatNumber(amount(goal.assumed_return_annual_pct))}% · monthly contribution: {formatMoney(amount(goal.monthly_contribution))}</p>
          <p>Projected value: {formatMoney(amount(goal.projected_value))}</p>
          <p className="text-xs text-[var(--text-muted)]">Formula: {String(goal.formula ?? "n/a")}. Assumed returns are not forecasts.</p>
          <h3 className="font-semibold">Goal range simulation</h3>
          <GoalFanChart chart={goal.fan_chart as Record<string, unknown> | undefined}
            fixCommand={'python -m niveshdristi portfolio refresh-data --portfolio "<name>"'} />
          <p className="text-xs text-[var(--text-muted)]">Simulation using your assumed return and the portfolio's historical volatility, not a forecast.</p>
        </Card>;
      })}
      </div> : <EmptyState title="No goals configured"
        detail="Add goal inputs to your local goals file; the API is read only."
        command={'$user = if ($env:NDR_USER_DATA_DIR) { $env:NDR_USER_DATA_DIR } else { Join-Path $env:LOCALAPPDATA \'NiveshDristi\\user\' }; notepad (Join-Path $user \'goals.json\')'} />}
      <Card title="Edit goals locally" className="mt-4">
        <p>Configure goals in the local user directory; no dashboard write endpoint exists.</p>
        <code>%LOCALAPPDATA%\NiveshDristi\user\goals.json</code>
      </Card>
    </>}
  </Shell>;
}
