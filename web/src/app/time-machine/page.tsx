"use client";

import { useEffect, useState } from "react";
import { ApiErrorBanner } from "@/app/providers";
import { Shell } from "@/components/shell";
import { AllocationDonut } from "@/components/portfolio";
import { Card, EmptyState, ErrorState, Skeleton } from "@/components/ui";
import { usePersonalDashboard } from "@/lib/usePersonalDashboard";
import { formatMarketDate, formatMoney } from "@/lib/format";

export default function TimeMachinePage() {
  const { data, error, loading, retry } = usePersonalDashboard();
  const series = data?.time_machine.series ?? [];
  const [index, setIndex] = useState(0);
  useEffect(() => setIndex(Math.max(0, series.length - 1)), [series.length]);
  const point = series[index];
  const values = series.map((item) => item.value);
  const low = Math.min(...values);
  const span = Math.max(...values) - low || 1;
  const coords = series.map((item, itemIndex) =>
    `${4 + itemIndex / Math.max(1, series.length - 1) * 92},${88 - (item.value - low) / span * 76}`,
  ).join(" ");
  const sectorRows = Object.entries(point?.sectors ?? {}).map(([label, value]) => ({ label, value }));
  return <Shell><ApiErrorBanner />
    <div className="nd-page-heading"><div><h1>Portfolio Time Machine</h1>
      <p>Revalue current holdings against stored daily closes.</p></div></div>
    {error && <ErrorState message={error} onRetry={retry} />}
    {loading && !data && <Card><Skeleton rows={5} /></Card>}
    {data?.status === "empty" && <EmptyState title="No portfolio history" detail="Import holdings and store daily prices to enable the time machine." command={data.fix_command} />}
    {data?.status === "ok" && <div className="nd-page-grid">
      <Card title="Current holdings backcast" className="nd-span-8">
        {point && data.time_machine.status === "ok" ? <>
          <strong className="text-2xl" title={`${data.time_machine.formula}; source: ${data.time_machine.source}`}>{formatMoney(point.value)}</strong>
          <p>As of {formatMarketDate(point.date, undefined, false)} · {data.time_machine.label}</p>
          <label className="nd-slider-label" htmlFor="time-machine-date">Replay stored dates</label>
          <input id="time-machine-date" type="range" min={0} max={Math.max(0, series.length - 1)}
            value={index} onChange={(event) => setIndex(Number(event.target.value))}
            aria-valuetext={point.date} />
          <div className="nd-chart-wrap"><svg className="nd-feature-chart" viewBox="0 0 100 100" role="img"
            aria-label="Current holdings backcast value by stored date">
            <title>{`${data.time_machine.formula}; source: ${data.time_machine.source}`}</title>
            <polyline points={coords} fill="none" stroke="var(--accent)" strokeWidth="1.5"
              pathLength="1000" className="nd-trace" />
          </svg></div>
          <p className="text-xs text-[var(--text-muted)]">Formula: {data.time_machine.formula}. Source: {data.time_machine.source}. Cash {data.time_machine.cash_included ? "included" : "excluded because no local cash value is configured"}.</p>
        </> : <EmptyState title="INSUFFICIENT DATA" detail={data.time_machine.reason ?? "Common stored daily closes are unavailable."} command={data.time_machine.fix_command} />}
      </Card>
      <Card title="Sector mix on selected date" className="nd-span-4">
        {point && sectorRows.length ? <>
          <AllocationDonut rows={sectorRows} label="Selected-date sector weights" />
          <ul>{sectorRows.map((row) => <li key={row.label} title="Sector value ÷ total backcast value">
            {row.label}: {row.value.toFixed(1)}%
          </li>)}</ul>
        </> : <EmptyState title="Sector mix unavailable" detail="No common stored holdings history exists for this date." command={data.time_machine.fix_command} />}
      </Card>
      <Card title="Interpretation" className="nd-span-12">
        <p>{data.time_machine.label ?? "INSUFFICIENT DATA"}. This is not actual returns and does not reconstruct past ownership.</p>
        <p className="text-xs text-[var(--text-muted)]">Sector percentages use stored profile classifications; missing classifications appear as Unmapped.</p>
      </Card>
    </div>}
  </Shell>;
}
