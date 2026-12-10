"use client";

import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { getDeepDive, getOverview, searchNames, type DeepDive, type FundOverview } from "@/lib/api";
import type { ChartBar } from "@/components/PriceChart";
import { useFundCtx } from "@/app/providers";
import { Shell } from "@/components/shell";
import QuoteHeader from "@/components/QuoteHeader";
import ExplorerHistory from "@/components/ExplorerHistory";
import { Badge, Card, ErrorState, Skeleton } from "@/components/ui";

const PriceChart = dynamic(() => import("@/components/PriceChart"), {
  ssr: false, loading: () => <Skeleton rows={4} />,
});

function displayName(symbol: string, realName?: string | null) {
  const match = symbol.match(/^SYN0*(\d+)$/);
  if (match) return `Synthetic Co ${match[1]} (demo)`;
  return realName || symbol;
}

export default function StockPage() {
  const params = useParams<{ symbol: string }>();
  const symbol = decodeURIComponent(String(params.symbol));
  const { fund, marketProfile } = useFundCtx();
  const [detail, setDetail] = useState<DeepDive | null>(null);
  const [overview, setOverview] = useState<FundOverview | null>(null);
  const [error, setError] = useState("");
  const [exchange, setExchange] = useState("NSE");
  const [resolvedName, setResolvedName] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    searchNames(symbol).then(({ results }) => {
      const exact = results.find((row) => row.ticker === symbol);
      if (active && exact) { setResolvedName(exact.name); setExchange(exact.exchange); }
    }).catch(() => { if (active) setResolvedName(null); });
    return () => { active = false; };
  }, [symbol]);
  useEffect(() => {
    if (!fund || !symbol) return;
    let active = true;
    setError("");
    getDeepDive(fund, symbol).then((value) => { if (active) setDetail(value); })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : String(cause)); });
    getOverview(fund).then((value) => { if (active) setOverview(value); })
      .catch(() => { if (active) setOverview(null); });
    return () => { active = false; };
  }, [fund, symbol]);
  const bars = useMemo<ChartBar[]>(() => {
    const candles = detail?.candles as ChartBar[] | undefined;
    return Array.isArray(candles) ? candles.map((bar) => ({ ...bar,
      date: String(bar.date), close: Number(bar.close), open: bar.open ?? null,
      high: bar.high ?? null, low: bar.low ?? null, volume: bar.volume ?? null })) : [];
  }, [detail]);
  const held = overview?.positions.some((position) => position.instrument.symbol === symbol) ?? false;
  const name = displayName(symbol, resolvedName ?? detail?.resolved_name);
  return <Shell>
    <div className="nd-page-heading">
      <div><h1>{name}</h1><p>{symbol} · company research and stored fund context</p></div>
      <div className="flex items-center gap-2">
        {/^(SYN\d+)$/.test(symbol) && <Badge tone="warning">SYNTHETIC DEMO</Badge>}
        <label className="sr-only" htmlFor="quote-exchange">Quote exchange</label>
        <select id="quote-exchange" aria-label="Quote exchange" className="nd-button"
          value={exchange} onChange={(event) => setExchange(event.target.value)}>
          <option value="NSE">NSE</option><option value="BSE">BSE</option>
        </select>
      </div>
    </div>
    <QuoteHeader name={name} symbol={symbol} exchange={exchange} />
    <ExplorerHistory symbol={symbol} exchange={exchange} />
    {error && <ErrorState message={`Fund context unavailable: ${error}`} />}
    {!overview && fund && <Card className="mt-4"><Skeleton rows={3} /></Card>}
    {overview && held && <section className="mt-6">
      <div className="nd-page-heading"><div><h2>In selected fund</h2>
        <p>Ledger and stored snapshot values, separate from external company data.</p></div>
        <Badge>FUND SNAPSHOT</Badge>
      </div>
      <Card className="mb-4">
        {bars.length ? <PriceChart bars={bars}
          currencyCode={detail?.market_labels?.currency_code ?? overview.market_labels.currency_code}
          marketProfile={marketProfile}
          dark={typeof document !== "undefined" && document.documentElement.classList.contains("dark")}
          storageKey={`fund-${symbol}`} ariaLabel={`Fund stock chart ${symbol}`} /> :
          <p className="text-sm text-[var(--text-muted)]">No stored fund price data for this ticker.</p>}
      </Card>
      <div className="nd-page-grid">
        {(detail?.per_model ?? []).map((model) => <Card key={model.model_id} title={model.label}
          className="nd-span-6">
          <strong>{model.model_id}</strong>
          {model.conviction !== null && model.conviction !== undefined &&
            <p className="mt-2">Uncalibrated conviction: {model.conviction >= 0 ? "+" : ""}{model.conviction.toFixed(2)}</p>}
          <details><summary>Evidence</summary><p>{model.thesis}</p></details>
        </Card>)}
      </div>
      <p className="mt-4 text-xs text-[var(--text-muted)]">{detail?.banner} {detail?.disclaimer}</p>
    </section>}
    {overview && fund && !held && <p className="mt-4 text-sm text-[var(--text-muted)]">Not held in the selected fund.</p>}
  </Shell>;
}
