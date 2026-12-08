"use client";

import { useLiveQuotes } from "@/lib/useLiveQuotes";

const INDICES = [
  ["NIFTY 50", "^NSEI"], ["SENSEX", "^BSESN"],
  ["NIFTY BANK", "^NSEBANK"],
] as const;

export default function IndicesStrip() {
  const { data, error, age, flashed } = useLiveQuotes(INDICES.map(([, symbol]) => symbol));
  return <section className="grid gap-2 md:grid-cols-3 mb-4" aria-label="Indices">
    {INDICES.map(([name, symbol]) => {
      const row = data?.quotes.find((quote) => quote.symbol === symbol);
      return <div className="nd-card p-3 text-sm" key={symbol}>
        <strong>{name}</strong> <span className="nd-badge-caution">DELAYED</span>
        <p className={flashed[symbol] === "up" ? "nd-badge-pos" :
          flashed[symbol] === "down" ? "nd-badge-neg" : ""}>
          {row?.last?.toLocaleString() ?? "not available"}{" "}
          {row?.change_pct === null || row?.change_pct === undefined ? "" :
            `(${row.change_pct.toFixed(2)}%)`}
        </p>
        <p className="text-xs">{row?.error || error || data?.market_state || "pending"}</p>
        {row?.status === "pending" && <p className="text-xs">Quote pending · server refresher is fetching this index</p>}
        <p className="text-xs">updated {age}s ago · fetched at{" "}
          {row?.updated_at ?? "not available"}</p>
        <p className="text-[10px]">Yahoo Finance via yfinance, unverified, possibly delayed</p>
      </div>;
    })}
  </section>;
}
