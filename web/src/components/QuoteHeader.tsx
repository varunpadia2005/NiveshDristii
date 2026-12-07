"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, getQuotes, type QuoteData } from "@/lib/api";

const NOTICE = "BROKER/VENDOR QUOTE, NOT FUND DATA, NOT INVESTMENT ADVICE";

export default function QuoteHeader({ name, symbol, exchange }:
    { name: string; symbol: string; exchange: string }) {
  const [quote, setQuote] = useState<QuoteData | null>(null);
  const [error, setError] = useState<{ message: string; hint: string } | null>(null);
  const [stale, setStale] = useState(false);
  const [retryAt, setRetryAt] = useState(0);
  const [retryCountdown, setRetryCountdown] = useState(0);
  const quoteRef = useRef<QuoteData | null>(null);
  const retryAtRef = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const failures = useRef(0);
  quoteRef.current = quote;
  retryAtRef.current = retryAt;

  const load = useCallback(async () => {
    if (document.visibilityState !== "visible") return;
    try {
      const result = await getQuotes([symbol], exchange);
      setQuote(result.quotes[0] ?? null);
      quoteRef.current = result.quotes[0] ?? null;
      setError(null);
      setStale(false);
      failures.current = 0;
      if (result.market_open && document.visibilityState === "visible") {
        timer.current = setTimeout(load, 5000);
      }
    } catch (e: unknown) {
      const err = e instanceof ApiError ? e : new ApiError(0, String(e), "");
      setError({ message: err.status === 503 ? "Provider not configured" : err.error,
        hint: err.status === 503 ? "run nd quotes profile example" : err.hint });
      if (err.status === 429 && quoteRef.current && document.visibilityState === "visible") {
        failures.current += 1;
        const wait = Math.min(60_000, 5000 * 2 ** Math.min(failures.current, 4));
        setRetryAt(Date.now() + wait);
        retryAtRef.current = Date.now() + wait;
        timer.current = setTimeout(load, wait);
      }
    }
  }, [exchange, symbol]);

  useEffect(() => {
    const schedule = () => {
      if (timer.current) clearTimeout(timer.current);
      if (document.visibilityState === "visible") void load();
    };
    const visible = () => {
      if (document.visibilityState === "visible") schedule();
      else if (timer.current) clearTimeout(timer.current);
    };
    schedule();
    document.addEventListener("visibilitychange", visible);
    const staleTimer = setInterval(() => {
      const current = quoteRef.current;
      setStale(Boolean(current && Date.now() - Date.parse(current.fetched_at) > 15_000));
      setRetryCountdown(Math.max(0, Math.ceil((retryAtRef.current - Date.now()) / 1000)));
    }, 1000);
    return () => {
      document.removeEventListener("visibilitychange", visible);
      if (timer.current) clearTimeout(timer.current);
      clearInterval(staleTimer);
    };
  }, [load]);

  const direction = quote ? quote.change > 0 ? "up" : quote.change < 0 ? "down" : "unchanged" : "";
  const arrow = quote ? quote.change > 0 ? "↑" : quote.change < 0 ? "↓" : "→" : "";
  return (
    <section className="nd-card p-4 mt-3" aria-label="Broker or vendor quote">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <strong>{name}</strong>{" "}
          <span className="rounded px-2 py-0.5 text-xs font-mono"
            style={{ background: "var(--bg-primary)" }}>{symbol} · {exchange}</span>
        </div>
        {quote && <div className="text-sm">
          <strong>{quote.last.toLocaleString()}</strong>{" "}
          <span aria-label={`change ${direction}`}>
            {arrow} {direction} ({quote.change >= 0 ? "+" : ""}{quote.change.toFixed(2)}, {quote.change_pct >= 0 ? "+" : ""}{quote.change_pct.toFixed(2)}%)
          </span>
        </div>}
      </div>
      {quote && <div className="flex flex-wrap gap-3 text-xs mt-2"
        style={{ color: "var(--text-muted)" }}>
        <span>Day range: {quote.low ?? "—"} – {quote.high ?? "—"}</span>
        <span>Volume: {quote.volume?.toLocaleString() ?? "—"}</span>
        <span>Exchange time: {quote.exchange_timestamp ?? "—"}</span>
        <span>{quote.freshness_label}</span>
        {stale && <strong role="status">Quote is stale</strong>}
      </div>}
      {error && <div className="nd-badge-neg !block rounded-lg p-2 mt-3 text-sm" role="alert">
        {error.message}{error.hint && <div className="text-xs">{error.hint}</div>}
        {retryCountdown > 0 && <div className="text-xs">Rate limited; retrying in {retryCountdown}s.</div>}
        <button className="underline mt-1" onClick={() => {
          if (timer.current) clearTimeout(timer.current);
          void load();
        }}>Retry</button>
      </div>}
      {!quote && !error && <div className="text-sm mt-2">Loading quote…</div>}
      <p className="text-[10px] mt-3" style={{ color: "var(--text-muted)" }}>{NOTICE}</p>
    </section>
  );
}
