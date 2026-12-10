"use client";

import { useEffect, useMemo, useState } from "react";
import type { PersonalDashboard } from "@/lib/api";
import { formatMoney, formatNumber, formatSignedPercent } from "@/lib/format";
import { Card, EmptyState } from "@/components/ui";

type Tile = PersonalDashboard["visuals"]["treemap"][number];
type Pair = PersonalDashboard["visuals"]["correlation_pairs"][number];

export function SectorTreemap({ items, source, fixCommand }: {
  items: Tile[]; source: string; fixCommand: string;
}) {
  const groups = useMemo(() => {
    const result = new Map<string, Tile[]>();
    items.forEach((item) => result.set(item.sector, [...(result.get(item.sector) ?? []), item]));
    return [...result.entries()].map(([sector, stocks]) => ({
      sector, stocks, weight: stocks.reduce((sum, stock) => sum + stock.weight_pct, 0),
    }));
  }, [items]);
  if (!items.length) return <EmptyState title="INSUFFICIENT DATA"
    detail="Stored prices and priced local holdings are needed for tile weights." command={fixCommand} />;
  return <div>
    <div className="nd-treemap" aria-label="Sector treemap sized by current portfolio weight">
      {groups.map((group) => <section key={group.sector} className="nd-treemap-sector"
        style={{ flexGrow: Math.max(group.weight, 0.01) }}>
        <header>{group.sector} · {formatNumber(group.weight)}%</header>
        <div className="nd-treemap-stocks">{group.stocks.map((stock) => {
          const shade = stock.period_change_pct === null ? 0 : Math.min(42, Math.abs(stock.period_change_pct));
          return <article key={stock.symbol} className="nd-treemap-tile"
            data-direction={stock.period_change_pct === null ? "unknown" : stock.period_change_pct >= 0 ? "up" : "down"}
            style={{ flexGrow: Math.max(stock.weight_pct, 0.01), "--tile-shade": `${shade}%` } as React.CSSProperties}
            title={`Area: ${formatNumber(stock.weight_pct)}% of portfolio. Shade: stored-period return ${formatSignedPercent(stock.period_change_pct)}. Source: ${source}`}>
            <strong>{stock.symbol}</strong><span>{formatNumber(stock.weight_pct)}%</span>
            <small>{formatSignedPercent(stock.period_change_pct)}</small>
          </article>;
        })}</div>
      </section>)}
    </div>
    <p className="text-xs text-[var(--text-muted)]">Area: current holding weight. Shade: stored-period price return. {source}</p>
  </div>;
}

export function CorrelationNetwork({ holdings, pairs, source, fixCommand }: {
  holdings: PersonalDashboard["holdings"]; pairs: Pair[]; source: string; fixCommand: string;
}) {
  const [threshold, setThreshold] = useState(0.7);
  const nodes = holdings.filter((row) => row.quantity !== null && row.weight_pct !== null);
  const positions = nodes.map((node, index) => {
    const angle = (index / Math.max(nodes.length, 1)) * Math.PI * 2 - Math.PI / 2;
    return { symbol: node.symbol, weight: node.weight_pct ?? 0,
      x: 180 + Math.cos(angle) * 125, y: 140 + Math.sin(angle) * 96 };
  });
  const location = new Map(positions.map((node) => [node.symbol, node]));
  const edges = pairs.filter((pair) => pair.correlation >= threshold &&
    location.has(pair.left) && location.has(pair.right));
  const adjacency = new Map<string, Set<string>>();
  edges.forEach(({ left, right }) => {
    adjacency.set(left, (adjacency.get(left) ?? new Set()).add(right));
    adjacency.set(right, (adjacency.get(right) ?? new Set()).add(left));
  });
  const clusters: Set<string>[] = [];
  const visited = new Set<string>();
  adjacency.forEach((_, symbol) => {
    if (visited.has(symbol)) return;
    const cluster = new Set<string>();
    const pending = [symbol];
    while (pending.length) {
      const next = pending.pop()!;
      if (visited.has(next)) continue;
      visited.add(next);
      cluster.add(next);
      pending.push(...(adjacency.get(next) ?? []));
    }
    clusters.push(cluster);
  });
  const clusterStrength = (cluster: Set<string>) => {
    const internal = edges.filter((edge) => cluster.has(edge.left) && cluster.has(edge.right));
    return internal.reduce((sum, edge) => sum + edge.correlation, 0) / internal.length;
  };
  const strongestCluster = clusters.sort((left, right) =>
    clusterStrength(right) - clusterStrength(left))[0] ?? new Set<string>();
  if (nodes.length < 2) return <EmptyState title="INSUFFICIENT DATA"
    detail="At least two priced holdings are required for a correlation network." command={fixCommand} />;
  return <div>
    <label className="nd-slider-label" htmlFor="correlation-threshold"
      title="Pearson correlation of aligned stored daily returns; source: locally stored price history">
      Minimum daily-return correlation: {threshold.toFixed(2)}</label>
    <input id="correlation-threshold" type="range" min="0" max="1" step="0.05" value={threshold}
      onChange={(event) => setThreshold(Number(event.target.value))} />
    <svg viewBox="0 0 360 280" className="nd-network" role="img"
      aria-label={`Holding correlation network, edge threshold ${threshold.toFixed(2)}`}>
      {edges.map((edge) => {
        const start = location.get(edge.left)!;
        const end = location.get(edge.right)!;
        const highlighted = strongestCluster.has(edge.left) && strongestCluster.has(edge.right);
        return <line key={`${edge.left}-${edge.right}`} x1={start.x} y1={start.y} x2={end.x} y2={end.y}
          stroke={highlighted ? "var(--accent-purple)" : "var(--accent-blue)"}
          strokeWidth={highlighted ? 3 : 1.5} opacity={highlighted ? ".9" : ".55"}>
          <title>{`${edge.left} – ${edge.right}: ${edge.correlation.toFixed(3)} correlation; source: stored daily returns`}</title>
        </line>;
      })}
      {positions.map((node) => <g key={node.symbol}>
        <circle cx={node.x} cy={node.y} r={Math.max(7, Math.min(18, 5 + node.weight / 5))}
          fill={strongestCluster.has(node.symbol) ? "var(--accent-purple)" : "var(--accent)"}
          stroke="var(--bg-card)" strokeWidth="2">
          <title>{`${node.symbol}; node size by portfolio weight ${formatNumber(node.weight)}%`}</title>
        </circle>
        <text x={node.x} y={node.y + 28} textAnchor="middle" fill="var(--text-primary)" fontSize="9">{node.symbol}</text>
      </g>)}
    </svg>
    <p className="text-xs text-[var(--text-muted)]">Edges show stored daily-return correlation at or above the slider threshold. The connected cluster with the highest mean correlation is highlighted. {source}</p>
    {!edges.length && <p>No stored pair meets this threshold. {fixCommand}</p>}
  </div>;
}

export function PortfolioRadar({ radar, fixCommand }: {
  radar: PersonalDashboard["visuals"]["radar"]; fixCommand: string;
}) {
  const axes = radar.axes;
  const complete = axes.length === 5 && axes.every((axis) => axis.value !== null);
  const coords = axes.map((axis, index) => {
    const angle = (index / Math.max(axes.length, 1)) * Math.PI * 2 - Math.PI / 2;
    const radius = complete ? (axis.value ?? 0) / 100 * 88 : 0;
    return { ...axis, x: 100 + Math.cos(angle) * radius, y: 100 + Math.sin(angle) * radius,
      labelX: 100 + Math.cos(angle) * 97, labelY: 100 + Math.sin(angle) * 97 };
  });
  return <div>
    {complete ? <svg viewBox="0 0 200 200" className="nd-radar" role="img" aria-label="Portfolio metric radar">
      {[25, 50, 75, 100].map((level) => <polygon key={level}
        points={axes.map((_, index) => {
          const angle = (index / axes.length) * Math.PI * 2 - Math.PI / 2;
          return `${100 + Math.cos(angle) * level * 0.88},${100 + Math.sin(angle) * level * 0.88}`;
        }).join(" ")} fill="none" stroke="var(--border-card)" />)}
      <polygon points={coords.map((axis) => `${axis.x},${axis.y}`).join(" ")}
        fill="color-mix(in srgb, var(--accent) 18%, transparent)" stroke="var(--accent)" strokeWidth="2" />
      {coords.map((axis) => <text key={axis.label} x={axis.labelX} y={axis.labelY} textAnchor="middle"
        fill="var(--text-primary)" fontSize="7"><title>{`${axis.formula}; source: ${axis.source}`}</title>{axis.label}</text>)}
    </svg> : <p className="nd-state">INSUFFICIENT DATA · Stored metrics are incomplete; no axes are filled with estimates. {fixCommand}</p>}
    <ul className="nd-radar-key">{axes.map((axis) => <li key={axis.label} title={`${axis.formula}. Source: ${axis.source}`}>
      {axis.label}: <strong>{axis.value === null ? "n/a" : `${formatNumber(axis.value)} / 100`}</strong>
      <small>{axis.formula} · {axis.source}</small>
    </li>)}</ul>
  </div>;
}

export function RebalancePlayground({ data }: { data: PersonalDashboard }) {
  const rows = data.rebalance.class_rows;
  const [targets, setTargets] = useState<Record<string, number | null>>({});
  const [costRate, setCostRate] = useState("");
  const [taxRate, setTaxRate] = useState("");
  const [asOf, setAsOf] = useState("");
  useEffect(() => {
    setTargets(Object.fromEntries(rows.map((row) => {
      const label = String(row.label ?? "");
      const proposed = typeof row.target === "number" ? row.target :
        typeof row.actual === "number" ? row.actual : null;
      return [label, proposed];
    })));
  }, [rows]);
  const planTotal = Object.values(targets).reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const complete = rows.length > 0 && rows.every((row) => targets[String(row.label ?? "")] !== null) && Math.abs(planTotal - 100) < 0.1;
  const turnover = complete && data.kpis.total_value !== null
    ? rows.reduce((sum, row) => {
      const label = String(row.label ?? "");
      const actual = typeof row.actual === "number" ? row.actual : null;
      const target = targets[label];
      return sum + (actual !== null && target !== null && target !== undefined
        ? Math.abs(target - actual) * data.kpis.total_value! / 100 : 0);
    }, 0) / 2 : null;
  const validCostRate = costRate !== "" && Number.isFinite(Number(costRate)) && Number(costRate) >= 0 && Number(costRate) <= 100;
  const validTaxRate = taxRate !== "" && Number.isFinite(Number(taxRate)) && Number(taxRate) >= 0 && Number(taxRate) <= 100;
  const cost = turnover !== null && validCostRate
    ? turnover * Number(costRate) / 100 : null;
  const tax = (() => {
    if (!complete || !validTaxRate || !asOf) return null;
    let gain = 0;
    for (const row of rows) {
      const label = String(row.label ?? "");
      const current = typeof row.actual === "number" ? row.actual : null;
      const target = targets[label];
      if (current === null || target === null || target === undefined || target >= current) continue;
      const classValue = data.kpis.total_value === null ? null : data.kpis.total_value * current / 100;
      if (!classValue || classValue <= 0) return null;
      const sellFraction = Math.min(1, (current - target) / current);
      const members = data.holdings.filter((holding) => holding.asset_class === label && holding.value !== null);
      if (members.some((holding) => holding.gain === null)) return null;
      gain += members.reduce((sum, holding) => sum + Math.max(0, (holding.gain ?? 0) * sellFraction), 0);
    }
    return Number.isFinite(Number(taxRate)) ? gain * Number(taxRate) / 100 : null;
  })();
  return <Card title="Rebalance playground">
    <p>What-if only. No write, order, or execution path exists. Target weights begin with stored policy targets; missing targets use the observed weight only.</p>
    <div className="nd-rate-inputs">
      <label title="Your estimated transaction-cost assumption, from 0 to 100 percent.">Estimated trading cost (%)<input type="number" min="0" max="100" step="0.01" value={costRate} onChange={(event) => setCostRate(event.target.value)} /></label>
      <label title="Your tax-rate assumption, from 0 to 100 percent; verify current rates.">Assumed tax rate (%)<input type="number" min="0" max="100" step="0.1" value={taxRate} onChange={(event) => setTaxRate(event.target.value)} /></label>
      <label>Rate as-of date<input type="date" value={asOf} onChange={(event) => setAsOf(event.target.value)} /></label>
    </div>
    <p title="Sum of proposed asset-class weights; source: local policy targets and your slider inputs.">Planned weight total: {formatNumber(planTotal)}% {complete ? "· complete" : "· adjust to 100% for totals"}</p>
    <div className="nd-playground-rows">{rows.map((row, index) => {
      const label = String(row.label ?? "Unlabelled class");
      const actual = typeof row.actual === "number" ? row.actual : null;
      const policy = typeof row.target === "number" ? row.target : null;
      const target = targets[label] ?? null;
      return <div key={`${label}-${index}`} className="nd-playground-row">
        <label htmlFor={`rebalance-${index}`} title="Observed weight = stored class value ÷ stored total portfolio value; source: imported holdings and stored prices.">{label} · observed {actual === null ? "n/a" : `${formatNumber(actual)}%`}</label>
        {target === null ? <p>INSUFFICIENT DATA · no stored weight for a starting value.</p> : <>
          <input id={`rebalance-${index}`} type="range" min="0" max="100" step="0.5" value={target}
            onChange={(event) => setTargets((current) => ({ ...current, [label]: Number(event.target.value) }))} />
          <p title="Before drift = observed weight − policy target; after drift = proposed weight − policy target. Source: stored holdings, prices, and local policy.">
            Proposed {formatNumber(target)}% · before drift {actual === null || policy === null ? "n/a" : `${formatNumber(actual - policy)} pp`} · after drift {policy === null ? "n/a" : `${formatNumber(target - policy)} pp`}
          </p>
        </>}
      </div>;
    })}</div>
    <p title="Estimated costs = half of summed absolute class value changes × entered rate. Source: stored portfolio value and your assumption.">
      Estimated costs: {cost === null ? "n/a; enter a rate from 0–100% and make a complete plan" : formatMoney(cost)}
    </p>
    <p title="Tax estimate = entered rate × positive stored gains × proportional class sale fraction; no loss offsets. Source: imported cost basis, stored prices, and your assumption.">
      Estimated tax effect: {tax === null ? "n/a; enter a 0–100% rate/as-of date and use complete stored gains" : formatMoney(tax)}
    </p>
    <p className="text-xs text-[var(--text-muted)]">Tax rate as of {asOf || "not set"}; verify current rates, not tax advice. Estimated values are assumptions, not orders.</p>
  </Card>;
}
