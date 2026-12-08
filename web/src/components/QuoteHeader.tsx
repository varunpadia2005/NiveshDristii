"use client";

import { useLiveQuotes } from "@/lib/useLiveQuotes";
import { useFundCtx } from "@/app/providers";
import { formatMarketDate, formatMoney, formatNumber, formatSignedPercent } from "@/lib/format";
import { Badge, Card, PriceChange, Stat } from "@/components/ui";

const NOTICE = "Yahoo Finance via yfinance, unverified, possibly delayed; not fund data or investment advice";

export default function QuoteHeader({ name, symbol, exchange }:
    { name: string; symbol: string; exchange: string }) {
  const { marketProfile } = useFundCtx();
  const requestSymbol = exchange === "BSE" && !symbol.endsWith(".BO")
    ? `${symbol}.BO` : symbol;
  const { data, error, age } = useLiveQuotes(
    exchange === "NSE" || exchange === "BSE" ? [requestSymbol] : []);
  const quote = data?.quotes.find((row) => row.symbol === requestSymbol);
  return <Card className="mt-3">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div><p className="mb-1 text-sm text-[var(--text-muted)]">{name} · {symbol} · {exchange}</p>
        <strong className="text-3xl tracking-tight">{formatMoney(quote?.last, marketProfile)}</strong>
        <div className="mt-2"><PriceChange value={quote?.change_pct}>
          {formatSignedPercent(quote?.change_pct)}
        </PriceChange></div>
      </div>
      <Badge tone="warning">{quote?.freshness_label ?? "DELAYED / UNVERIFIED"}</Badge>
    </div>
    {exchange !== "NSE" && exchange !== "BSE" ?
      <p className="mt-4 text-sm">Quote mapping is not available for this exchange.</p> :
      quote?.status === "ok" ? <div className="mt-5 grid gap-4 sm:grid-cols-4">
        <Stat label="Open" value={formatMoney(quote.open, marketProfile)} />
        <Stat label="Day low" value={formatMoney(quote.low, marketProfile)} />
        <Stat label="Day high" value={formatMoney(quote.high, marketProfile)} />
        <Stat label="Volume" value={formatNumber(quote.volume, marketProfile, 0)} />
      </div> : <p className="mt-4 text-sm text-[var(--text-secondary)]">
        {quote?.error || error || (quote?.status === "pending"
          ? "Quote pending · the server refresher is fetching this symbol"
          : "Quote not available")}
      </p>}
    <div className="mt-4 flex flex-wrap justify-between gap-2 text-xs text-[var(--text-muted)]">
      <span>{data?.market_state ?? "Market status unavailable"} · updated {age ?? "n/a"}s ago</span>
      <span>Exchange bar {formatMarketDate(quote?.exchange_timestamp, marketProfile)} · fetched {formatMarketDate(quote?.updated_at, marketProfile)}</span>
    </div>
    <p className="mb-0 mt-3 text-[10px] text-[var(--text-muted)]">{NOTICE}</p>
  </Card>;
}
