"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, getExplore, getNamesStatus, searchNames, type ExploreResult, type NameHit } from "@/lib/api";
import { useFundCtx } from "@/app/providers";
import { Shell } from "@/components/shell";
import PriceChart from "@/components/PriceChart";
import QuoteHeader from "@/components/QuoteHeader";
import { formatMoney, formatNumber } from "@/lib/format";
import { Badge, Card, EmptyState, ErrorState, Skeleton, Stat } from "@/components/ui";

const PERIODS = ["1M", "3M", "6M", "1Y", "5Y", "max"];
const FIELDS = ["trailingPE", "forwardPE", "priceToBook", "bookValue", "marketCap",
  "dividendYield", "returnOnEquity", "debtToEquity", "trailingEps",
  "fiftyTwoWeekHigh", "fiftyTwoWeekLow"];

export default function ExplorerPage() {
  const { marketProfile } = useFundCtx();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<NameHit[]>([]);
  const [selected, setSelected] = useState<NameHit | null>(null);
  const [period, setPeriod] = useState("1Y");
  const [result, setResult] = useState<ExploreResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [namesStored, setNamesStored] = useState<boolean | null>(null);
  const [countdown, setCountdown] = useState(0);
  useEffect(() => { getNamesStatus().then((value) => setNamesStored(value.stored))
    .catch(() => setNamesStored(false)); }, []);
  useEffect(() => {
    if (!query.trim()) { setHits([]); return; }
    const controller = new AbortController();
    const timer = setTimeout(() => searchNames(query.trim(), 20, controller.signal)
      .then((value) => { if (!controller.signal.aborted) setHits(value.results); })
      .catch(() => { if (!controller.signal.aborted) setHits([]); }), 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query]);
  const load = useCallback(async (refresh = false) => {
    if (!selected) return;
    setLoading(true); setError(null);
    try { setResult(await getExplore(selected.ticker, period, refresh)); }
    catch (cause: unknown) {
      setResult(null);
      const err = cause instanceof ApiError ? cause : new ApiError(0, String(cause), "");
      setError(err);
      if (err.status === 429) setCountdown(30);
    } finally { setLoading(false); }
  }, [selected, period]);
  useEffect(() => {
    if (!countdown) return;
    const timer = setInterval(() => setCountdown((value) => Math.max(0, value - 1)), 1000);
    return () => clearInterval(timer);
  }, [countdown]);
  const fetchCommand = selected
    ? `python -m niveshdristi data store-yahoo --tickers ${selected.ticker} --period 1y`
    : undefined;
  return <Shell>
    <div className="nd-page-heading"><div><h1>Explorer</h1>
      <p>Stored daily history and company details, separate from fund records.</p></div>
      <Badge tone="warning">THIRD-PARTY · UNVERIFIED</Badge></div>
    {namesStored === false && <EmptyState title="Company search list is not stored"
      detail="Refresh the local company name list before searching."
      command="python -m niveshdristi data names refresh" />}
    <Card title="Find a company" className="mb-4">
      <div className="relative max-w-xl">
        <input aria-label="Search companies" className="nd-text-input w-full"
          placeholder="Company name or ticker" value={query}
          onChange={(event) => setQuery(event.target.value)} />
        {hits.length > 0 && <div className="nd-search-results" role="listbox">
          {hits.map((hit) => <button role="option" key={hit.ticker}
            className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-[var(--bg-primary)]"
            onClick={() => { setSelected(hit); setQuery(""); setHits([]); setResult(null); setError(null); }}>
            <span>{hit.name}</span><code>{hit.ticker}</code><Badge>{hit.exchange}</Badge>
          </button>)}
        </div>}
      </div>
    </Card>
    {!selected && <EmptyState title="Select a company to begin"
      detail="Search by company name or ticker. The page only displays data already stored or fetched through the configured provider." />}
    {selected && <>
      <QuoteHeader name={selected.name} symbol={selected.ticker} exchange={selected.exchange} />
      <Card className="mt-4 mb-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div><h2 className="m-0 text-lg font-semibold">Daily history</h2>
            <p className="m-0 text-xs text-[var(--text-muted)]">{result?.source ?? "Yahoo Finance via yfinance, unverified, possibly delayed"}</p></div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="History period">
            {PERIODS.map((value) => <button key={value}
              className={`nd-filter-chip ${period === value ? "is-active" : ""}`}
              aria-pressed={period === value} onClick={() => setPeriod(value)}>{value}</button>)}
            <button className="nd-primary-button" onClick={() => void load()}
              disabled={loading || countdown > 0}>{loading ? "Loading…" : "Load history"}</button>
          </div>
        </div>
      </Card>
      {error?.status === 404 && <EmptyState
        title={`No stored history for ${selected.ticker} yet`}
        detail="Prices and fundamentals appear after a successful fetch."
        command={fetchCommand} copyCommand />}
      {error && error.status !== 404 && <ErrorState
        message={`${error.error}${error.hint ? ` · ${error.hint}` : ""}${countdown ? ` · retry in ${countdown}s` : ""}`}
        onRetry={() => void load(true)} />}
      {loading && <Card className="mt-4"><Skeleton rows={6} /></Card>}
      {result && !loading && <>
        <div className="nd-page-grid mb-4">
          <Card className="nd-span-12"><div className="flex flex-wrap gap-3 text-xs text-[var(--text-muted)]">
            <span>{result.banner}</span><span>{result.meta.rows} bars</span>
            <span>Fetched {result.meta.fetched_at}</span>
            <span>Cache {result.from_cache ? `${Math.round(result.cache_age_s / 60)} min old` : "miss"}</span>
          </div></Card>
        </div>
        {result.bars.length ? <Card title="Price chart" className="mb-4">
          <PriceChart bars={result.bars.map((bar) => ({ ...bar }))}
            marketProfile={marketProfile} currencyCode={marketProfile?.currency_code ?? ""}
            dark={typeof document !== "undefined" && document.documentElement.classList.contains("dark")}
            storageKey="explorer" ariaLabel={`Explorer chart ${selected.ticker}`} />
        </Card> : <EmptyState title={`No stored history for ${selected.ticker} yet`}
          detail="Prices and fundamentals appear after a successful fetch."
          command={fetchCommand} copyCommand />}
        <Card title="Fundamentals" className="mb-4">
          <p className="text-xs text-[var(--text-muted)]">{result.fundamentals?.source ?? "Yahoo Finance via yfinance, unverified, possibly delayed"} · fetched {result.fundamentals?.fetched_at ?? "not fetched yet"}</p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {FIELDS.map((field) => {
              const value = result.fundamentals?.[field];
              const formatted = value === null || value === undefined ? "not available" :
                field === "marketCap" || field === "bookValue"
                  ? formatMoney(typeof value === "number" ? value : null, marketProfile)
                  : formatNumber(typeof value === "number" ? value : null, marketProfile);
              return <Stat key={field} label={field} value={formatted} />;
            })}
          </div>
        </Card>
      </>}
    </>}
  </Shell>;
}
