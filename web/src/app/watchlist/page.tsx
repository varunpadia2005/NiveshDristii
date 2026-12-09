"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { getExternalStock, getExternalWatchlist, getOverview, getWatchlist,
  type ExternalStock, type Watchlist, type WatchRow } from "@/lib/api";
import { useLiveQuotes } from "@/lib/useLiveQuotes";
import { useFundCtx } from "@/app/providers";
import { Shell } from "@/components/shell";
import { formatMoney, formatSignedPercent } from "@/lib/format";
import { Badge, Card, DataTable, EmptyState, ErrorState, PriceChange,
  Skeleton, Sparkline, type DataColumn } from "@/components/ui";

type DisplayRow = WatchRow & { trend: number[] };
const COLUMNS: DataColumn<DisplayRow>[] = [
  { key: "symbol", label: "Company", value: (row) => row.symbol,
    render: (row) => <Link className="font-semibold text-[var(--text-primary)]"
      href={`/stock/${encodeURIComponent(row.symbol)}`}>{row.symbol}</Link> },
  { key: "price", label: "Last close", numeric: true, value: (row) => row.last_close,
    render: (row) => formatMoney(row.last_close) },
  { key: "change", label: "Change", numeric: true,
    value: (row) => row.prev_close && row.change !== null ? row.change / row.prev_close * 100 : null,
    render: (row) => { const pct = row.prev_close && row.change !== null ? row.change / row.prev_close * 100 : null;
      return <PriceChange value={pct}>{formatSignedPercent(pct)}</PriceChange>; } },
  { key: "trend", label: "Stored range", value: (row) => row.trend.at(-1),
    render: (row) => <Sparkline values={row.trend} label={`${row.symbol} stored close history`} /> },
  { key: "status", label: "Data", value: (row) => row.has_data ? "stored" : "missing",
    render: (row) => <Badge tone={row.has_data ? "positive" : "warning"}>{row.has_data ? "STORED" : "NO DATA"}</Badge> },
];

function displayName(symbol: string) {
  const match = symbol.match(/^SYN0*(\d+)$/);
  return match ? `Synthetic Co ${match[1]} (demo)` : symbol;
}

export default function WatchlistPage() {
  const { fund, marketProfile } = useFundCtx();
  const [watchlist, setWatchlist] = useState<Watchlist | null>(null);
  const [held, setHeld] = useState<Set<string>>(new Set());
  const [external, setExternal] = useState<string[]>([]);
  const [histories, setHistories] = useState<Record<string, ExternalStock | null>>({});
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    getExternalWatchlist().then((result) => {
      if (!active) return;
      setExternal(result.symbols);
      Promise.all(result.symbols.slice(0, 25).map(async (symbol) => {
        try { return [symbol, await getExternalStock(symbol)] as const; }
        catch { return [symbol, null] as const; }
      })).then((rows) => { if (active) setHistories(Object.fromEntries(rows)); });
    }).catch(() => { if (active) setExternal([]); });
    return () => { active = false; };
  }, [retry]);
  useEffect(() => {
    if (!fund) return;
    let active = true;
    Promise.all([getWatchlist(fund), getOverview(fund)]).then(([list, overview]) => {
      if (active) { setWatchlist(list); setHeld(new Set(overview.positions.map((row) => row.instrument.symbol))); setError(""); }
    }).catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : String(cause)); });
    return () => { active = false; };
  }, [fund, retry]);
  const live = useLiveQuotes(external.slice(0, 25));
  const rows = useMemo(() => (watchlist?.rows ?? []).filter((row) => {
    const text = `${row.symbol} ${displayName(row.symbol)}`.toUpperCase();
    if (query && !text.includes(query.toUpperCase())) return false;
    if (filter === "Held" && !held.has(row.symbol)) return false;
    if (filter === "Gainers" && !(row.change !== null && row.change > 0)) return false;
    if (filter === "Losers" && !(row.change !== null && row.change < 0)) return false;
    return true;
  }).map((row) => ({ ...row, trend: row.closes })), [watchlist, query, filter, held]);
  return <Shell>
    <div className="nd-page-heading"><div><h1>Watchlist</h1>
      <p>Tracked fund symbols and a separate local external list.</p></div>
      <Badge>READ ONLY</Badge></div>
    {error && <ErrorState message={error} onRetry={() => setRetry((value) => value + 1)} />}
    <Card title="External watchlist" className="mb-4"
      action={<Badge tone="warning">UNVERIFIED · DELAYED</Badge>}>
      {external.length ? <div className="nd-table-scroll"><table className="nd-table">
        <thead><tr><th>Symbol</th><th className="is-numeric">Price</th><th>Change</th><th>Trend</th><th>Updated</th></tr></thead>
        <tbody>{external.map((symbol) => {
          const quote = live.data?.quotes.find((row) => row.symbol === symbol);
          const bars = histories[symbol]?.history.bars ?? [];
          return <tr key={symbol}><td><Link href={`/stock/${encodeURIComponent(symbol)}`}>{symbol}</Link></td>
            <td className="is-numeric">{formatMoney(quote?.last, marketProfile)}</td>
            <td><PriceChange value={quote?.change_pct}>{formatSignedPercent(quote?.change_pct)}</PriceChange></td>
            <td><Sparkline values={bars.map((bar) => bar.close)} label={`${symbol} stored history`} /></td>
            <td>{quote?.updated_at ?? "not available"}</td></tr>;
        })}</tbody>
      </table></div> : <EmptyState title="No local external watchlist"
        detail={'Save symbols as JSON, for example {"symbols":["RELIANCE"]}; this screen stays read only.'}
        command={'$store = if ($env:NDR_EXPLORE_DIR) { $env:NDR_EXPLORE_DIR } else { Join-Path $env:LOCALAPPDATA \'NiveshDristi\\explore\' }; notepad (Join-Path $store \'watchlist.json\')'}
        copyCommand />}
      <p className="mb-0 mt-3 text-xs text-[var(--text-muted)]">Yahoo Finance via yfinance, unverified, possibly delayed; not fund data.</p>
    </Card>
    <Card title="Selected fund watchlist" action={<span className="text-xs text-[var(--text-muted)]">As of {watchlist?.as_of ?? "n/a"}</span>}>
      <div className="mb-4 flex flex-wrap gap-2">
        <input aria-label="Search watchlist" className="nd-text-input min-w-48"
          placeholder="Name or ticker" value={query} onChange={(event) => setQuery(event.target.value)} />
        {[["All", "All"], ["Held", "Held"], ["Gainers", "Gainers"], ["Losers", "Losers"]].map(([key, label]) =>
          <button key={key} className={`nd-filter-chip ${filter === key ? "is-active" : ""}`}
            onClick={() => setFilter(key)}>{label}</button>)}
      </div>
      {!watchlist && !error && <Skeleton rows={6} />}
      {watchlist?.rows.length === 0 && <EmptyState title="No symbols tracked"
        detail="The selected fund has no watchlist rows." />}
      {watchlist && watchlist.rows.length > 0 && rows.length === 0 && <EmptyState title="No matches"
        detail="Clear the search or filter to see tracked symbols." />}
      {rows.length > 0 && <DataTable rows={rows} columns={COLUMNS}
        rowKey={(row) => row.symbol} />}
    </Card>
  </Shell>;
}
