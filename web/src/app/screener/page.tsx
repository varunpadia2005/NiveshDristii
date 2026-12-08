"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Shell } from "@/components/shell";
import { getScreener, type ScreenerResponse } from "@/lib/api";
import { useLiveQuotes } from "@/lib/useLiveQuotes";

const SOURCE = "Yahoo Finance via yfinance, unverified, possibly delayed";
const NUMERIC = ["price", "volume", "marketCap", "trailingPE", "priceToBook",
  "dividendYield", "returnOnEquity", "debtToEquity",
  "fifty_two_week_position", "return_1m", "return_6m", "return_1y"];
const format = (value: number | string | null | undefined) =>
  value === null || value === undefined ? "n/a" :
    typeof value === "number" ? value.toLocaleString() : value;

export default function ScreenerPage() {
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [sort, setSort] = useState("symbol");
  const [desc, setDesc] = useState(false);
  const [result, setResult] = useState<ScreenerResponse | null>(null);
  const [error, setError] = useState("");
  const [visibleCount, setVisibleCount] = useState(20);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("nd-screener-filters") || "{}");
      if (saved && typeof saved === "object") setFilters(saved);
    } catch { /* invalid local filters use defaults */ }
  }, []);
  const apply = () => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) if (value.trim()) query.set(key, value);
    query.set("sort", sort);
    if (desc) query.set("desc", "1");
    localStorage.setItem("nd-screener-filters", JSON.stringify(filters));
    getScreener(query).then((value) => {
      setResult(value); setVisibleCount(20); setError("");
    }).catch((cause) => setError(String(cause)));
  };
  useEffect(() => { getScreener().then(setResult).catch((cause) =>
    setError(`Screener data unavailable: ${String(cause)}`)); }, []);
  const visible = result?.rows.slice(0, visibleCount) ?? [];
  const live = useLiveQuotes(visible.slice(0, 25).map((row) => row.symbol));
  const update = (key: string, value: string) => setFilters((prior) =>
    ({ ...prior, [key]: value }));
  return <Shell>
    <h1 className="text-xl font-semibold">External stock screener</h1>
    <p className="text-xs">{SOURCE} · fetched at {result?.fetched_at ?? "not available"}</p>
    <p className="text-sm">{result?.with_data ?? 0} of {result?.total ?? 0} stocks have data</p>
    <details className="nd-card p-3 my-3"><summary>Filters and sorting</summary>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mt-3">
        {NUMERIC.map((field) => <div key={field} className="text-xs">
          <label>{field} minimum<input type="number" value={filters[`${field}_min`] ?? ""}
            onChange={(event) => update(`${field}_min`, event.target.value)}
            className="w-full p-1" /></label>
          <label>{field} maximum<input type="number" value={filters[`${field}_max`] ?? ""}
            onChange={(event) => update(`${field}_max`, event.target.value)}
            className="w-full p-1" /></label>
        </div>)}
        <label>Sector<input value={filters.sector ?? ""}
          onChange={(event) => update("sector", event.target.value)} /></label>
        <label>Large-cap threshold (INR)<input type="number" value={filters.large_min ?? ""}
          onChange={(event) => update("large_min", event.target.value)} /></label>
        <label>Mid-cap threshold (INR)<input type="number" value={filters.mid_min ?? ""}
          onChange={(event) => update("mid_min", event.target.value)} /></label>
        <label>Cap bucket<select value={filters.market_cap_bucket ?? ""}
          onChange={(event) => update("market_cap_bucket", event.target.value)}>
          <option value="">Any</option><option value="large">Large</option>
          <option value="mid">Mid</option><option value="small">Small</option>
        </select></label>
        <label>Sort by<select value={sort} onChange={(event) => setSort(event.target.value)}>
          <option value="symbol">Symbol</option>{NUMERIC.map((field) =>
            <option key={field} value={field}>{field}</option>)}
        </select></label>
        <label><input type="checkbox" checked={desc}
          onChange={(event) => setDesc(event.target.checked)} /> Descending</label>
      </div>
      <button className="underline mt-3" onClick={apply}>Apply filters</button>
      <p className="text-xs">Cap buckets use only the thresholds you enter; no default classification.</p>
    </details>
    {error && <p role="alert">{error}</p>}
    {!result?.total && <p className="nd-card p-4">No external data stored. Run{" "}
      <code>nd data store-yahoo --universe nifty50</code>.</p>}
    {result && result.total > 0 && !result.rows.length &&
      <p>No stocks match these filters; null fields are excluded from numeric filters.</p>}
    {visible.length > 0 && <div className="overflow-x-auto"><table className="text-sm">
      <thead><tr>{["Symbol", "Sector", "Price", "Live price", "Volume", "PE", "PB",
        "Market cap", "Dividend", "ROE", "Debt/equity", "52W position",
        "1M return", "6M return", "1Y return"].map((title) =>
        <th key={title} className="p-2">{title}</th>)}</tr></thead>
      <tbody>{visible.map((row) => {
        const quote = live.data?.quotes.find((item) => item.symbol === row.symbol);
        return <tr key={row.symbol}>
          <td><Link href={`/stock/${encodeURIComponent(row.symbol)}`}>{row.name || row.symbol}</Link></td>
          <td>{row.sector ?? "n/a"}</td><td>{format(row.price)}</td>
          <td>{format(quote?.last)} <small>DELAYED</small></td>
          <td>{format(row.volume)}</td><td>{format(row.trailingPE)}</td>
          <td>{format(row.priceToBook)}</td><td>{format(row.marketCap)}</td>
          <td>{format(row.dividendYield)}</td><td>{format(row.returnOnEquity)}</td>
          <td>{format(row.debtToEquity)}</td><td>{format(row.fifty_two_week_position)}</td>
          <td>{format(row.return_1m)}</td><td>{format(row.return_6m)}</td>
          <td>{format(row.return_1y)}</td>
        </tr>;
      })}</tbody>
    </table></div>}
    {result && result.rows.length > visibleCount && <button className="underline mt-3"
      onClick={() => setVisibleCount((count) => count + 20)}>Show more</button>}
    <p className="text-xs mt-3">Live requests cover displayed rows only · {live.data?.market_state ?? "not available"} ·
      updated {live.age}s ago · {SOURCE}</p>
  </Shell>;
}
