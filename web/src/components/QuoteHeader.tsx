"use client";

import { useLiveQuotes } from "@/lib/useLiveQuotes";

const NOTICE = "Yahoo Finance via yfinance, unverified, possibly delayed; " +
  "not fund data or investment advice";

export default function QuoteHeader({ name, symbol, exchange }:
    { name: string; symbol: string; exchange: string }) {
  const requestSymbol = exchange === "BSE" ? `${symbol}.BO` : symbol;
  const { data, error, age, flashed } = useLiveQuotes(
    exchange === "NSE" || exchange === "BSE" ? [requestSymbol] : []);
  const quote = data?.quotes.find((row) => row.symbol === requestSymbol);
  const flash = flashed[requestSymbol];
  return <section className="nd-card p-4 mt-3" aria-label="Yahoo quote">
    <div className="flex items-center justify-between gap-3 flex-wrap">
      <div><strong>{name}</strong>{" "}<span className="font-mono text-xs">{symbol} · {exchange}</span></div>
      <span className="nd-badge-caution">DELAYED / UNVERIFIED</span>
    </div>
    {exchange !== "NSE" && exchange !== "BSE" ? <p>Quote mapping is not available.</p> :
      quote?.status === "ok" ? <>
        {data?.market_open && quote.exchange_timestamp &&
          Date.now() - Date.parse(quote.exchange_timestamp) > 90_000 &&
          <p className="nd-badge-caution">Delayed by ~{Math.round((Date.now() - Date.parse(quote.exchange_timestamp)) / 60_000)} min · showing last returned bar</p>}
        <div className={flash === "up" ? "nd-badge-pos" : flash === "down" ?
          "nd-badge-neg" : ""}>
          <strong>{quote.last?.toLocaleString() ?? "not available"}</strong>{" "}
          {quote.change === null || quote.change === undefined ? "not available" :
            `${quote.change >= 0 ? "↑ up" : "↓ down"} ${quote.change.toFixed(2)}`}{" "}
          {quote.change_pct === null || quote.change_pct === undefined ? "" :
            `(${quote.change_pct.toFixed(2)}%)`}
        </div>
        <p className="text-xs">Open {quote.open ?? "not available"} · Day range{" "}
          {quote.low ?? "not available"}–{quote.high ?? "not available"} · Volume{" "}
          {quote.volume?.toLocaleString() ?? "not available"}</p>
        <p className="text-xs">{data?.market_state} · updated {age}s ago ·{" "}
          exchange bar {quote.exchange_timestamp ?? "not available"} · fetched at {quote.updated_at ?? "not available"}</p>
      </> : <p className="text-sm mt-2">{quote?.error || error ||
        (quote?.status === "pending" ? "Quote pending · refresher is fetching this symbol" :
          "Quote not available")}</p>}
    <p className="text-[10px] mt-3">{NOTICE}</p>
  </section>;
}
