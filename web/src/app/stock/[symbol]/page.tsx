"use client";

// P20-WEB S3c: Stock detail route — name + tags, price chart with range
// pills, per-model signal cards with conviction bars, position info,
// orders for the symbol. Honest labels only.

import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { getDeepDive, getOverview, searchNames, DeepDive, FundOverview } from "@/lib/api";
import type { ChartBar } from "@/components/PriceChart";

const PriceChart = dynamic(() => import("@/components/PriceChart"),
  { ssr: false, loading: () => (
      <div className="nd-card p-6 animate-pulse text-sm">
        Loading chart…
      </div>
    ) });
import { useFundCtx } from "@/app/providers";
import { Shell } from "@/components/shell";
import { ApiErrorBanner } from "@/app/providers";
import QuoteHeader from "@/components/QuoteHeader";
import ExplorerHistory from "@/components/ExplorerHistory";


function displayName(symbol: string, realName?: string | null) {
  const m = symbol.match(/^SYN0*(\d+)$/);
  if (m) return `Synthetic Co ${m[1]} (demo)`;
  return realName || symbol;
}

export default function StockPage() {
  const params = useParams<{ symbol: string }>();
  const symbol = decodeURIComponent(String(params.symbol));
  const { fund } = useFundCtx();
  const [dd, setDd] = useState<DeepDive | null>(null);
  const [ov, setOv] = useState<FundOverview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [quoteExchange, setQuoteExchange] = useState("NSE");
  const [quoteName, setQuoteName] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setQuoteName(null);
    searchNames(symbol).then(({ results }) => {
      const exact = results.find((r) => r.ticker === symbol);
      if (active && exact) { setQuoteName(exact.name); setQuoteExchange(exact.exchange); }
    }).catch(() => {});
    return () => { active = false; };
  }, [symbol]);
  useEffect(() => {
    if (!fund || !symbol) return;
    getDeepDive(fund, symbol).then(setDd).catch(
      (e) => setErr(`${e.error} — ${e.hint}`));
    getOverview(fund).then(setOv).catch(() => setOv(null));
  }, [fund, symbol]);

  // WEB-FEAT-1: candles arrive as [{date, close, high, low, volume}]
  // dicts (deep_dive to_dicts -> JSON). Map into ChartBar[] for
  // <PriceChart>. Only stored values — never invented.
  const bars = useMemo<ChartBar[]>(() => {
    const c = dd?.candles as ChartBar[] | undefined;
    if (!Array.isArray(c)) return [];
    return c.map((b) => ({ date: String(b.date),
      open: b.open ?? null, high: b.high ?? null,
      low: b.low ?? null, close: Number(b.close),
      volume: b.volume ?? null }));
  }, [dd]);

  const labels = dd?.market_labels
    ?? ov?.market_labels
    ?? { market_id: "", market_name: "", currency_code: "", timezone: "" };
  const dark = typeof document !== "undefined"
    && document.documentElement.classList.contains("dark");
  return (
    <Shell>
      <ApiErrorBanner />
      <h1 className="text-xl font-semibold mb-1">
        Stock detail: {displayName(symbol, dd?.resolved_name)}
      </h1>
      <p className="text-xs mb-2" style={{ color: "var(--text-muted)" }}>
        ticker: {symbol}
      </p>
      <label className="text-xs">Quote exchange{" "}
        <select aria-label="Quote exchange" id="quote-exchange"
          value={quoteExchange} onChange={(e) => setQuoteExchange(e.target.value)}
          className="rounded px-2 py-1 ml-1"
          style={{ background: "var(--bg-primary)", color: "var(--text-primary)" }}>
          <option value="NSE">NSE</option><option value="BSE">BSE</option>
        </select>
      </label>
      <QuoteHeader name={displayName(symbol, quoteName ?? dd?.resolved_name)}
        symbol={symbol} exchange={quoteExchange} />
      {(!fund || (ov && !ov.positions.some((p) => p.instrument.symbol === symbol))) &&
        <ExplorerHistory symbol={symbol} exchange={quoteExchange} />}
      {/^SYN\d+$/.test(symbol) && (
        <span className="nd-badge-caution">synthetic demo data</span>
      )}
      {err && <div className="nd-badge-neg">{err}</div>}
      {!dd && !err ? (
        <div className="nd-card p-6 animate-pulse text-sm">Loading…</div>
      ) : (
        dd && ov?.positions.some((p) => p.instrument.symbol === symbol) && (
          <>
            <div className="nd-card p-4 mt-3">
              {bars.length > 0 ? (
                <PriceChart bars={bars}
                  currencyCode={labels?.currency_code ?? ""}
                  dark={dark}
                  storageKey={`stock-${symbol}`}
                  ariaLabel={`Price chart for ${displayName(symbol, dd?.resolved_name)}`} />
              ) : (
                <div className="text-sm" style={{ color: "var(--text-muted)" }}>
                  no stored price data for this symbol in this fund
                </div>
              )}
            </div>

            <div className="nd-card p-4 mt-4 text-sm">
              {ov?.positions.some(
                (p) => p.instrument.symbol === symbol)
                ? <span className="nd-badge-pos">held in this fund</span>
                : <span style={{ color: "var(--text-muted)" }}>
                    not held in this fund
                  </span>}
            </div>

            <h2 className="text-lg font-semibold mt-6 mb-2">
              Per-model signals
            </h2>
            <div className="grid gap-3 md:grid-cols-2">
              {(dd.per_model ?? []).map((m) => (
                <div key={m.model_id} className="nd-card p-4">
                  <div className="font-medium">{m.model_id}</div>
                  <div className="text-xs" style={{
                    color: "var(--text-muted)" }}>{m.label}</div>
                  {m.conviction !== null && m.conviction !== undefined && (
                    <div className="mt-2">
                      <div className="h-2 rounded-full overflow-hidden"
                        style={{ background: "var(--border-card)" }}>
                        <div className="h-full"
                          style={{
                            width: `${Math.min(100,
                              Math.abs(m.conviction) * 100)}%`,
                            background: "var(--accent)",
                          }} />
                      </div>
                      <div className="text-xs mt-1">
                        conviction (uncalibrated): {m.conviction >= 0 ? "+" : ""}
                        {Number(m.conviction).toFixed(2)}
                      </div>
                    </div>
                  )}
                  <details className="text-xs mt-2">
                    <summary className="cursor-pointer">Why?</summary>
                    <span>{m.thesis}</span>
                  </details>
                </div>
              ))}
            </div>

            <div className="text-xs mt-4"
              style={{ color: "var(--text-muted)" }}>
              {dd.banner} {dd.disclaimer}
            </div>
          </>
        )
      )}
    </Shell>
  );
}

