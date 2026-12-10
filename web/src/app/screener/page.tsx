"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Shell } from "@/components/shell";
import { getScreener, type ScreenerResponse, type ScreenerRow } from "@/lib/api";
import { formatCompactMoney, formatMoney, formatNumber, formatSignedPercent } from "@/lib/format";
import { useFundCtx } from "@/app/providers";
import { useLiveQuotes } from "@/lib/useLiveQuotes";
import { Badge, Card, DataTable, EmptyState, ErrorState, PriceChange,
  Skeleton, Sparkline, type DataColumn } from "@/components/ui";

const FILTERS = ["price", "volume", "marketCap", "trailingPE", "priceToBook",
  "dividendYield", "returnOnEquity", "debtToEquity", "fifty_two_week_position",
  "return_1m", "return_6m", "return_1y"];
type SavedFilter = { name: string; values: Record<string, string> };

type ScreenerDisplayRow = ScreenerRow & { livePrice?: number | null; liveStatus?: string };
const COLUMNS: DataColumn<ScreenerDisplayRow>[] = [
  { key: "company", label: "Company", value: (row) => row.name || row.symbol,
    render: (row) => <Link href={`/stock/${encodeURIComponent(row.symbol)}`}
      className="font-semibold text-[var(--text-primary)]">{row.name || row.symbol}
      <small className="ml-2 text-[var(--text-muted)]">{row.symbol}</small></Link> },
  { key: "sector", label: "Sector", value: (row) => row.sector },
  { key: "price", label: "Stored price", numeric: true, value: (row) => row.price,
    render: (row) => formatMoney(row.price) },
  { key: "change", label: "Change", numeric: true, value: (row) => row.change_pct,
    render: (row) => <PriceChange value={row.change_pct}>{formatSignedPercent(row.change_pct)}</PriceChange> },
  { key: "live", label: "Delayed quote", numeric: true, value: (row) => row.livePrice,
    render: (row) => <span>{formatMoney(row.livePrice)} <Badge tone="warning">{row.liveStatus ?? "N/A"}</Badge></span> },
  { key: "trend", label: "Trend", value: (row) => row.sparkline?.at(-1),
    render: (row) => <Sparkline values={row.sparkline ?? []} label={`${row.symbol} stored price trend`} /> },
  { key: "marketCap", label: "Market cap", numeric: true, value: (row) => row.marketCap,
    render: (row) => formatCompactMoney(row.marketCap) },
  { key: "trailingPE", label: "P/E", numeric: true, value: (row) => row.trailingPE,
    render: (row) => formatNumber(row.trailingPE) },
  { key: "priceToBook", label: "P/B", numeric: true, value: (row) => row.priceToBook,
    render: (row) => formatNumber(row.priceToBook) },
  { key: "return_1m", label: "1M", numeric: true, value: (row) => row.return_1m,
    render: (row) => formatSignedPercent(row.return_1m) },
  { key: "return_1y", label: "1Y", numeric: true, value: (row) => row.return_1y,
    render: (row) => formatSignedPercent(row.return_1y) },
];

export default function ScreenerPage() {
  const { marketProfile } = useFundCtx();
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [sort, setSort] = useState("symbol");
  const [desc, setDesc] = useState(false);
  const [result, setResult] = useState<ScreenerResponse | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<SavedFilter[]>([]);
  const [savedName, setSavedName] = useState("");
  const [retry, setRetry] = useState(0);
  const live = useLiveQuotes(result?.rows.slice(0, 25).map((row) => row.symbol) ?? []);
  useEffect(() => {
    try {
      const raw = localStorage.getItem("nd-screener-filters");
      const savedValues = raw ? JSON.parse(raw) as Record<string, string> : {};
      setFilters(savedValues);
      setSaved(JSON.parse(localStorage.getItem("nd-screener-saved") || "[]") as SavedFilter[]);
    } catch { setSaved([]); }
    getScreener().then(setResult).catch((cause: unknown) =>
      setError(cause instanceof Error ? cause.message : String(cause)));
  }, [retry]);
  const active = useMemo(() => Object.entries(filters).filter(([, value]) => value.trim()), [filters]);
  const rows: ScreenerDisplayRow[] = (result?.rows ?? []).map((row) => {
    const quote = live.data?.quotes.find((item) => item.symbol === row.symbol);
    return { ...row, livePrice: quote?.last ?? null, liveStatus: quote?.status };
  });
  const apply = () => {
    const query = new URLSearchParams();
    for (const [key, value] of active) query.set(key, value);
    query.set("sort", sort);
    if (desc) query.set("desc", "1");
    localStorage.setItem("nd-screener-filters", JSON.stringify(filters));
    getScreener(query).then((value) => { setResult(value); setError(""); })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)));
  };
  const update = (key: string, value: string) => setFilters((previous) => ({ ...previous, [key]: value }));
  const saveFilter = () => {
    if (!savedName.trim()) return;
    const next = [...saved.filter((item) => item.name !== savedName.trim()),
      { name: savedName.trim(), values: filters }];
    setSaved(next);
    localStorage.setItem("nd-screener-saved", JSON.stringify(next));
    setSavedName("");
  };
  const loadFilter = (name: string) => {
    const item = saved.find((candidate) => candidate.name === name);
    if (item) setFilters(item.values);
  };
  return <Shell>
    <div className="nd-page-heading">
      <div><h1>Stock screener</h1><p>Explore the locally stored universe; unavailable fields remain n/a.</p></div>
      <Badge tone="warning">UNVERIFIED · POSSIBLY DELAYED</Badge>
    </div>
    {error && <ErrorState message={`Screener data unavailable: ${error}`}
      onRetry={() => setRetry((value) => value + 1)} />}
    <div className="nd-page-grid">
      <Card title="Filters" className="nd-span-4">
        <label className="nd-field">Sector
          <input value={filters.sector ?? ""} onChange={(event) => update("sector", event.target.value)} />
        </label>
        <label className="nd-field">Cap bucket
          <select value={filters.market_cap_bucket ?? ""} onChange={(event) => update("market_cap_bucket", event.target.value)}>
            <option value="">Any bucket</option><option value="large">Large</option>
            <option value="mid">Mid</option><option value="small">Small</option>
          </select>
        </label>
        <div className="grid grid-cols-2 gap-2">
          {FILTERS.map((field) => <fieldset key={field} className="nd-filter-range">
            <legend>{field.replaceAll("_", " ")}</legend>
            <input aria-label={`${field} minimum`} type="number" placeholder="Min"
              value={filters[`${field}_min`] ?? ""} onChange={(event) => update(`${field}_min`, event.target.value)} />
            <input aria-label={`${field} maximum`} type="number" placeholder="Max"
              value={filters[`${field}_max`] ?? ""} onChange={(event) => update(`${field}_max`, event.target.value)} />
          </fieldset>)}
        </div>
        <label className="nd-field">Sort by
          <select value={sort} onChange={(event) => setSort(event.target.value)}>
            <option value="symbol">Symbol</option>{FILTERS.map((field) => <option key={field}>{field}</option>)}
          </select>
        </label>
        <label className="nd-check"><input type="checkbox" checked={desc}
          onChange={(event) => setDesc(event.target.checked)} />Descending</label>
        <button className="nd-primary-button mt-3 w-full" onClick={apply}>Apply filters</button>
        <p className="text-xs text-[var(--text-muted)]">Cap buckets use only thresholds configured by the data source.</p>
        <div className="mt-4 border-t border-[var(--border-card)] pt-4">
          <label className="nd-field">Saved filters
            <select value="" onChange={(event) => loadFilter(event.target.value)}>
              <option value="">Load saved filter</option>{saved.map((item) => <option key={item.name}>{item.name}</option>)}
            </select>
          </label>
          <div className="flex gap-2">
            <input aria-label="Saved filter name" placeholder="Filter name" value={savedName}
              onChange={(event) => setSavedName(event.target.value)} />
            <button className="nd-button" onClick={saveFilter}>Save</button>
          </div>
        </div>
      </Card>
      <Card title="Results" className="nd-span-8"
        action={<span className="text-xs text-[var(--text-muted)]">{result?.with_data ?? 0} / {result?.total ?? 0} covered</span>}>
        <div className="mb-3 flex flex-wrap gap-2" aria-label="Active filters">
          {active.length ? active.map(([key, value]) => <button type="button" className="nd-filter-chip"
            key={key} onClick={() => update(key, "")}>{key}: {value} ×</button>) :
            <span className="text-xs text-[var(--text-muted)]">No active filters</span>}
        </div>
        {!result && !error && <Skeleton rows={8} />}
        {result?.total === 0 && <EmptyState title="No stored stock data"
          detail="Fetch the configured universe before screening."
          command="python -m niveshdristi data store-yahoo --universe nifty50" />}
        {result && result.total > 0 && result.rows.length === 0 && <EmptyState title="No matches"
          detail="No stored rows match these filters. Null values are excluded from numeric filters." />}
        {result && result.rows.length > 0 && <DataTable rows={rows} columns={COLUMNS}
          rowKey={(row) => row.symbol} caption={`${result.source} · fetched ${result.fetched_at ?? "n/a"}`} />}
        {result && <p className="mb-0 mt-3 text-xs text-[var(--text-muted)]">
          Live quote checks are available on the stock page. Data source: {result.source}.
        </p>}
        {!marketProfile && <p className="text-xs text-[var(--text-muted)]">Market formatting profile not available.</p>}
      </Card>
    </div>
  </Shell>;
}
