"use client";

import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";
import { CountUp } from "@/components/motion";

export function PortfolioKpi({ title, value, detail, tone = "blue", children }:
    { title: string; value: ReactNode; detail?: ReactNode;
      tone?: "blue" | "green" | "purple" | "teal"; children?: ReactNode }) {
  return <section className="nd-portfolio-kpi" data-tone={tone}>
    <p className="m-0 text-sm text-[var(--text-secondary)]">{title}</p>
    <div className="mt-3 text-2xl font-bold tabular-nums">{value}</div>
    {detail && <p className="mb-0 mt-2 text-xs text-[var(--text-muted)]">{detail}</p>}
    {children}
  </section>;
}

export function ScoreRing({ score, label, size = 112 }:
    { score: number | null; label?: string; size?: number }) {
  const valid = score !== null && Number.isFinite(score);
  const shown = valid ? Math.max(0, Math.min(100, score)) : 0;
  return <div className="inline-flex items-center gap-3">
    <div className="nd-score-ring" role="img"
      aria-label={valid ? `${label ?? "Score"}: ${shown.toFixed(0)} out of 100` : `${label ?? "Score"}: not available`}
      style={{ width: size, height: size, "--score": shown } as React.CSSProperties}>
      <span><CountUp value={valid ? shown : null} format={(value) => value.toFixed(0)} /></span>
    </div>
    {label && <span className="text-sm font-semibold">{label}</span>}
  </div>;
}

export function AllocationDonut({ rows, label = "Allocation" }:
    { rows: Array<{ label: string; value: number; color?: string }>; label?: string }) {
  const total = rows.reduce((sum, row) => sum + Math.max(0, row.value), 0);
  if (!total) return <div className="nd-state">{label}: not available</div>;
  const colors = ["var(--accent)", "var(--accent-blue)", "var(--accent-purple)",
    "var(--accent-teal)", "var(--caution)", "var(--neg)"];
  let offset = 0;
  const segments = rows.map((row, index) => {
    const length = Math.max(0, row.value) / total * 100;
    const segment = { ...row, length, offset, color: row.color ?? colors[index % colors.length] };
    offset += length;
    return segment;
  });
  return <svg className="nd-donut" viewBox="0 0 120 120" role="img" aria-label={label}>
    <circle cx="60" cy="60" r="43" fill="none" stroke="var(--border-card)" strokeWidth="18" />
    {segments.map((item) => <circle key={item.label} cx="60" cy="60" r="43"
      fill="none" stroke={item.color} strokeWidth="18" pathLength="100"
      strokeDashoffset={-item.offset} transform="rotate(-90 60 60)" className="nd-donut-segment"
      style={{ "--donut-segment": `${item.length} ${100 - item.length}` } as React.CSSProperties} />)}
    <text x="60" y="64" textAnchor="middle" fill="var(--text-primary)"
      fontSize="10" fontWeight="700">{label}</text>
  </svg>;
}

export function WeightBars({ rows, max = 100 }:
    { rows: Array<{ label: string; actual: number | null; target?: number | null }>;
      max?: number }) {
  return <div className="nd-bars">
    {rows.map((row) => <div className="nd-bar-row" key={row.label}>
      <span>{row.label}</span>
      <div className="nd-bar-track" aria-label={`${row.label} actual ${row.actual ?? "not available"}%`}>
        {row.actual !== null && <span className="nd-bar-fill" style={{
          width: `${Math.max(0, Math.min(100, row.actual / max * 100))}%`,
        }} />}
        {row.target !== null && row.target !== undefined && <span className="nd-bar-target"
          title={`Target ${row.target}%`}
          style={{ left: `${Math.max(0, Math.min(100, row.target / max * 100))}%` }} />}
      </div>
      <strong className="tabular-nums">{row.actual === null ? "n/a" : `${row.actual.toFixed(1)}%`}</strong>
    </div>)}
  </div>;
}

export function PortfolioLine({ values, label, height = 150 }:
    { values: Array<number | null>; label: string; height?: number }) {
  const finite = values.filter((value): value is number => value !== null && Number.isFinite(value));
  if (finite.length < 2) return <div className="nd-state">{label}: not available</div>;
  const low = Math.min(...finite);
  const span = Math.max(...finite) - low || 1;
  const points = values.flatMap((value, index) => value === null ? [] : [[
    4 + index / Math.max(values.length - 1, 1) * 92,
    height - 12 - (value - low) / span * (height - 24),
  ]]);
  const coords = points.map(([x, y]) => `${x},${y}`).join(" ");
  return <svg viewBox={`0 0 100 ${height}`} role="img" aria-label={label}
    className="nd-donut w-full">
    <polyline points={coords} fill="none" stroke="var(--accent)" strokeWidth="2" vectorEffect="non-scaling-stroke" pathLength="1000" className="nd-trace" />
  </svg>;
}

export function PortfolioCompareChart({ portfolio, benchmark, label }:
    { portfolio: Array<number | null>; benchmark: Array<number | null>;
      label: string }) {
  const finite = [...portfolio, ...benchmark].filter(
    (value): value is number => value !== null && Number.isFinite(value),
  );
  if (finite.length < 2) return <div className="nd-state">{label}: not available</div>;
  const low = Math.min(...finite);
  const span = Math.max(...finite) - low || 1;
  const points = (values: Array<number | null>) => values.flatMap((value, index) =>
    value === null ? [] : [`${4 + index / Math.max(values.length - 1, 1) * 92},${138 - (value - low) / span * 126}`],
  ).join(" ");
  return <svg viewBox="0 0 100 150" role="img" aria-label={label} className="nd-compare-chart">
    <polyline points={points(benchmark)} fill="none" stroke="var(--accent-purple)"
      strokeWidth="2" strokeDasharray="4 2" vectorEffect="non-scaling-stroke" pathLength="1000" className="nd-trace" />
    <polyline points={points(portfolio)} fill="none" stroke="var(--accent)"
      strokeWidth="2.5" vectorEffect="non-scaling-stroke" pathLength="1000" className="nd-trace" />
  </svg>;
}

export function Drawer({ title, open, onClose, children, shared = false }:
    { title: string; open: boolean; onClose: () => void; children: ReactNode; shared?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [open, onClose]);
  if (!open) return null;
  return <>
    <button className="nd-drawer-backdrop" onClick={onClose} aria-label="Close drawer" />
    <aside className={`nd-drawer${shared ? " nd-review-drawer" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
      <header className="mb-5 flex items-center justify-between gap-4">
        <h2 className="m-0 text-xl font-bold">{title}</h2>
        <button type="button" className="nd-button" onClick={onClose} aria-label="Close drawer">
          <X size={18} />
        </button>
      </header>
      {children}
    </aside>
  </>;
}
