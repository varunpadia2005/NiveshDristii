"use client";

// EXPLORER-1 S3: Market Explorer — search any NSE stock by name, load
// real daily candles from yfinance, clearly labelled as unverified
// third-party data. No signals, no ratings, no recommendations.

import { useCallback, useEffect, useState } from "react";
import {
  getExplore, getNamesStatus, searchNames, type ExploreResult,
  type NameHit,
} from "@/lib/api";
import { useFundCtx } from "@/app/providers";
import { Shell } from "@/components/shell";
import PriceChart from "@/components/PriceChart";
import QuoteHeader from "@/components/QuoteHeader";

const PERIODS = ["1M", "3M", "6M", "1Y", "5Y", "max"];

function ExplorerInner() {
  const { fund } = useFundCtx();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<NameHit[] | null>(null);
  const [selected, setSelected] = useState<{ ticker: string;
                                             name: string;
                                             exchange: string } | null>(null);
  const [period, setPeriod] = useState("1Y");
  const [result, setResult] = useState<ExploreResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<{ error: string; hint: string }
    | null>(null);
  const [namesStored, setNamesStored] = useState<boolean | null>(null);
  const [rateLimited, setRateLimited] = useState(false);
  const [countdown, setCountdown] = useState(0);

  useEffect(() => {
    getNamesStatus().then((d) => setNamesStored(d.stored))
      .catch(() => setNamesStored(false));
  }, []);

  useEffect(() => {
    if (!query.trim()) { setHits(null); return; }
    const controller = new AbortController();
    const t = setTimeout(() => {
      searchNames(query.trim(), 20).then((d) => setHits(d.results))
        .catch(() => setHits(null));
    }, 200);
    return () => { clearTimeout(t); controller.abort(); };
  }, [query]);

  const load = useCallback(async (ticker: string, refresh = false) => {
    setLoading(true); setError(null); setRateLimited(false);
    try {
      const r = await getExplore(ticker, period, refresh);
      setResult(r);
    } catch (e: unknown) {
      const obj = e as { error?: string; hint?: string; status?: number };
      setError({ error: obj.error ?? String(e), hint: obj.hint ?? "" });
      if (obj.status === 429) setRateLimited(true);
      setResult(null);
    } finally { setLoading(false); }
  }, [period]);

  // countdown for rate-limited Retry
  useEffect(() => {
    if (!rateLimited) return;
    const t = setInterval(() => setCountdown(
      (c) => (c > 0 ? c - 1 : 0)), 1000);
    return () => clearInterval(t);
  }, [rateLimited]);

  return (
    <Shell>
      <h1 className="text-xl font-semibold mb-1">Market Explorer</h1>
      <p className="text-xs mb-3" style={{ color: "var(--text-muted)" }}>
        search imported NSE and BSE company names; load supported daily candles
        (third-party, unverified — not fund data)
      </p>

      {/* search box */}
      <div className="relative mb-4">
        <input aria-label="search companies" placeholder="company name or ticker"
          value={query} onChange={(e) => setQuery(e.target.value)}
          className="rounded-lg px-3 py-2 text-sm w-full max-w-sm"
          style={{ background: "var(--bg-primary)",
                   color: "var(--text-primary)",
                   border: "1px solid var(--border-card)" }} />
        {query && hits && hits.length > 0 && (
          <div className="absolute mt-1 w-full max-w-sm rounded-xl border p-2 z-30"
            style={{ background: "var(--bg-card)",
                     borderColor: "var(--border-card)" }}>
            {hits.map((h) => (
              <button key={h.ticker}
                onClick={() => { setSelected({ ticker: h.ticker,
                                                 name: h.name,
                                                 exchange: h.exchange });
                                 setQuery(""); setHits(null);
                                 setResult(null); setError(null); }}
                className="flex items-center justify-between gap-2 w-full px-2 py-1 text-sm hover:opacity-70">
                <span>{h.name}</span>
                <span className="rounded px-1 text-xs font-mono"
                  style={{ background: "var(--bg-primary)" }}>
                  {h.ticker}</span>
                <span className="text-xs"
                  style={{ color: "var(--text-muted)" }}>
                  {h.exchange}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {namesStored === false && (
        <div className="nd-badge-caution !block rounded-xl p-3 mb-4 text-sm">
          names file not stored — run <code>nd data names refresh</code>{" "}
          first so search can find companies
        </div>
      )}

      {/* selected company */}
      {selected && (
        <QuoteHeader name={selected.name} symbol={selected.ticker}
          exchange={selected.exchange} />
      )}
      {selected && (
        <div className="nd-card p-4 mb-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <div className="font-semibold text-lg">{selected.name}</div>
              <span className="rounded px-2 py-0.5 text-xs font-mono"
                style={{ background: "var(--bg-primary)",
                         color: "var(--text-secondary)" }}>
                {selected.ticker}
              </span>
            </div>
            <div className="flex gap-2 items-center flex-wrap">
              {PERIODS.map((p) => (
                <button key={p} onClick={() => { setPeriod(p); }}
                  className="rounded-full px-3 py-1 text-sm"
                  style={{
                    border: period === p ? "1px solid var(--accent)"
                      : "1px solid var(--border-card)",
                    color: period === p ? "var(--accent)"
                      : "var(--text-secondary)",
                  }}>{p}</button>
              ))}
              <button onClick={() => load(selected.ticker)}
                disabled={loading || rateLimited}
                className="rounded-lg px-4 py-1.5 text-sm font-medium"
                style={{ background: "var(--accent)",
                         color: "#fff", border: "none",
                         opacity: loading || rateLimited ? 0.5 : 1 }}>
                {loading ? "Loading…" : "Load history"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* error state */}
      {error && (
        <div className="nd-badge-neg !block rounded-xl p-3 mb-4 text-sm">
          {error.error}
          <div className="mt-1 text-xs">{error.hint}</div>
          {rateLimited && (
            <div className="mt-1 text-xs">
              Rate limited — wait {countdown}s or a few minutes and click
              Retry.
            </div>
          )}
          <button onClick={() => { setError(null);
            if (selected) load(selected.ticker); }}
            className="mt-2 rounded-lg px-3 py-1 text-sm"
            style={{ border: "1px solid var(--border-card)",
                     color: "var(--text-primary)" }}>
            Retry
          </button>
        </div>
      )}

      {/* result */}
      {loading && !result && (
        <div className="nd-card p-6 animate-pulse text-sm">Loading…</div>
      )}
      {result && !loading && (
        <>
          <div className="nd-badge-neg !block rounded-xl p-3 mb-3 text-sm">
            {result.banner}
          </div>
          <div className="nd-card p-4 mb-3 text-xs flex flex-wrap gap-3"
            style={{ color: "var(--text-muted)" }}>
            <span>symbol: {result.meta.symbol}</span>
            <span>yfinance ticker: {result.meta.provider_symbol}</span>
            <span>fetched_at: {result.meta.fetched_at}</span>
            <span>bars: {result.meta.rows}</span>
            <span>from cache: {result.from_cache ? "yes" : "no"}</span>
            {result.from_cache && (
              <span>age: {Math.round(result.cache_age_s / 3600)}h</span>
            )}
            <span>{result.source}</span>
          </div>
          <PriceChart bars={result.bars.map((b) => ({
            date: b.date, open: b.open, high: b.high, low: b.low,
            close: b.close, volume: b.volume }))}
            currencyCode="INR" dark={false} storageKey="explorer"
            ariaLabel={`Explorer chart for ${selected?.name ?? result.meta.symbol}`} />
          <section className="nd-card p-4 mt-3" aria-label="Yahoo fundamentals">
            <h2 className="font-semibold">Fundamentals</h2>
            <p className="text-xs">{result.fundamentals?.source ?? 'Yahoo Finance via yfinance, unverified'} · fetched_at: {result.fundamentals?.fetched_at ?? 'not available'}</p>
            <dl className="grid grid-cols-2 gap-2 mt-2 text-sm">
              {['trailingPE', 'forwardPE', 'priceToBook', 'bookValue', 'marketCap',
                'dividendYield', 'returnOnEquity', 'debtToEquity', 'trailingEps',
                'fiftyTwoWeekHigh', 'fiftyTwoWeekLow'].map((field) =>
                <div key={field}><dt>{field}</dt><dd>{result.fundamentals?.[field] ?? 'not available'}</dd></div>)}
            </dl>
          </section>
        </>
      )}
      {!selected && !loading && !error && (
        <div className="nd-card p-6 text-sm" style={{ color: "var(--text-muted)" }}>
          Search for a company above, select it, and press
          &quot;Load history&quot; to fetch real daily candles from yfinance.
        </div>
      )}
    </Shell>
  );
}

export default function ExplorerPage() {
  return <ExplorerInner />;
}
