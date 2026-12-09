"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { MOTION } from "@/lib/motion";

export function Card({ children, className = "", title, action }: {
  children: ReactNode; className?: string; title?: string; action?: ReactNode;
}) {
  return <section className={`nd-card ${className}`}>
    {(title || action) && <header className="nd-card-heading">
      {title && <h2>{title}</h2>}{action}
    </header>}
    {children}
  </section>;
}

export function Stat({ label, value, detail, tone = "neutral" }: {
  label: string; value: ReactNode; detail?: ReactNode;
  tone?: "neutral" | "up" | "down";
}) {
  return <div className={`nd-stat nd-stat-${tone}`}>
    <span className="nd-stat-label">{label}</span>
    <strong className="nd-stat-value">{value}</strong>
    {detail && <span className="nd-stat-detail">{detail}</span>}
  </div>;
}

export function Badge({ children, tone = "neutral" }: {
  children: ReactNode; tone?: "neutral" | "positive" | "negative" | "warning";
}) {
  return <span className={`nd-badge nd-badge-${tone}`}>{children}</span>;
}

export function PriceChange({ value, children }: {
  value: number | null | undefined; children?: ReactNode;
}) {
  const previous = useRef(value);
  const [flash, setFlash] = useState("");
  useEffect(() => {
    let timer: number | undefined;
    if (value !== null && value !== undefined && previous.current !== null &&
        previous.current !== undefined && value !== previous.current) {
      setFlash(value > previous.current ? "up" : "down");
      timer = window.setTimeout(() => setFlash(""), MOTION.duration.flash);
    }
    previous.current = value;
    return () => { if (timer !== undefined) window.clearTimeout(timer); };
  }, [value]);
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return <span className="nd-change">n/a</span>;
  }
  const up = value >= 0;
  return <span className={`nd-change ${up ? "nd-up" : "nd-down"}`} data-flash={flash}>
    {up ? <ArrowUp size={14} aria-hidden="true" /> :
      <ArrowDown size={14} aria-hidden="true" />}
    <span>{children ?? `${up ? "+" : ""}${value.toFixed(2)}%`}</span>
  </span>;
}

export function Sparkline({ values, label }: { values: number[]; label: string }) {
  const finite = values.filter(Number.isFinite);
  if (finite.length < 2) return <span className="text-xs text-[var(--text-muted)]">n/a</span>;
  const low = Math.min(...finite);
  const span = Math.max(...finite) - low || 1;
  const points = finite.map((value, index) =>
    `${(index / (finite.length - 1)) * 100},${28 - ((value - low) / span) * 24}`,
  ).join(" ");
  return <svg viewBox="0 0 100 32" role="img" aria-label={label} className="nd-sparkline">
    <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" pathLength="1000" className="nd-trace" />
  </svg>;
}

export interface DataColumn<T> {
  key: string;
  label: string;
  numeric?: boolean;
  value: (row: T) => string | number | null | undefined;
  render?: (row: T) => ReactNode;
}

export function DataTable<T>({ rows, columns, rowKey, caption }: {
  rows: T[]; columns: DataColumn<T>[]; rowKey: (row: T) => string;
  caption?: string;
}) {
  const [sort, setSort] = useState<{ key: string; descending: boolean } | null>(null);
  const sorted = useMemo(() => {
    if (!sort) return rows;
    const column = columns.find((item) => item.key === sort.key);
    if (!column) return rows;
    return [...rows].sort((left, right) => {
      const a = column.value(left);
      const b = column.value(right);
      const result = typeof a === "number" && typeof b === "number"
        ? a - b : String(a ?? "").localeCompare(String(b ?? ""));
      return sort.descending ? -result : result;
    });
  }, [rows, columns, sort]);
  return <div className="nd-table-scroll">
    <table className="nd-table">
      {caption && <caption>{caption}</caption>}
      <thead><tr>{columns.map((column) => {
        const active = sort?.key === column.key;
        return <th key={column.key} scope="col"
          className={column.numeric ? "is-numeric" : ""}
          aria-sort={active ? (sort.descending ? "descending" : "ascending") : "none"}>
          <button type="button" className="nd-sort" onClick={() => setSort((previous) =>
            previous?.key === column.key
              ? { key: column.key, descending: !previous.descending }
              : { key: column.key, descending: false })}>
            {column.label}{active ? (sort.descending ? <ArrowDown size={13} /> :
              <ArrowUp size={13} />) : <ArrowUpDown size={13} />}
          </button>
        </th>;
      })}</tr></thead>
      <tbody>{sorted.map((row) => <tr key={rowKey(row)}>
        {columns.map((column) => <td key={column.key}
          className={column.numeric ? "is-numeric" : ""}>
          {column.render ? column.render(row) : String(column.value(row) ?? "n/a")}
        </td>)}
      </tr>)}</tbody>
    </table>
  </div>;
}

export function Skeleton({ rows = 3 }: { rows?: number }) {
  return <div className="nd-skeleton-stack" aria-label="Loading" role="status">
    {Array.from({ length: rows }, (_, index) => <span key={index} />)}
  </div>;
}

export function EmptyState({ title, detail, command, copyCommand = false }: {
  title: string; detail: string; command?: string; copyCommand?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  return <div className="nd-state" role="status">
    <strong>{title}</strong><p>{detail}</p>
    {command && <><code>{command}</code>{copyCommand && <><button type="button"
      className="nd-button ml-2" onClick={async () => {
        try { await navigator.clipboard.writeText(command); setCopied(true); }
        catch { setCopied(false); }
      }}>{copied ? "Copied" : "Copy command"}</button>
      <span className="sr-only" aria-live="polite">{copied ? "Command copied" : ""}</span></>}</>}
  </div>;
}

export function ErrorState({ message, onRetry }: {
  message: string; onRetry?: () => void;
}) {
  return <div className="nd-state nd-state-error" role="alert">
    <strong>Something went wrong</strong><p>{message}</p>
    {onRetry && <button type="button" className="nd-button" onClick={onRetry}>Retry</button>}
  </div>;
}

export function Tabs({ items, value, onChange, label = "Sections" }: {
  items: Array<{ value: string; label: string }>;
  value: string; onChange: (value: string) => void; label?: string;
}) {
  const panelId = `${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-panel`;
  return <div className="nd-tabs" role="tablist" aria-label={label}>
    {items.map((item) => <button type="button" role="tab"
      aria-selected={value === item.value} key={item.value}
      id={`${panelId}-${item.value.toLowerCase()}`}
      aria-controls={panelId}
      onClick={() => onChange(item.value)}>{item.label}</button>)}
  </div>;
}
