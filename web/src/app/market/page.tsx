"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getExternalMarket, type ExternalMarket, type ScreenerRow } from "@/lib/api";
import { formatMoney, formatSignedPercent } from "@/lib/format";
import { useFundCtx } from "@/app/providers";
import { Shell } from "@/components/shell";
import IndicesStrip from "@/components/IndicesStrip";
import { Badge, Card, EmptyState, ErrorState, PriceChange, Skeleton,
  Sparkline, Stat, DataTable, type DataColumn } from "@/components/ui";

const MOVER_COLUMNS: DataColumn<ScreenerRow>[] = [
  { key: "symbol", label: "Company", value: (row) => row.symbol,
    render: (row) => <Link href={`/stock/${encodeURIComponent(row.symbol)}`}
      className="font-semibold text-[var(--text-primary)]">{row.name || row.symbol}</Link> },
  { key: "price", label: "Price", numeric: true, value: (row) => row.price,
    render: (row) => formatMoney(row.price) },
  { key: "change", label: "Change", numeric: true, value: (row) => row.change_pct,
    render: (row) => <PriceChange value={row.change_pct}>{formatSignedPercent(row.change_pct)}</PriceChange> },
  { key: "trend", label: "Trend", value: (row) => row.sparkline?.at(-1),
    render: (row) => <Sparkline values={row.sparkline ?? []} label={`${row.symbol} stored price trend`} /> },
  { key: "sector", label: "Sector", value: (row) => row.sector },
];

function Movers({ title, rows }: { title: string; rows: ScreenerRow[] }) {
  return <Card title={title} className="nd-span-6">
    {rows.length ? <DataTable rows={rows} columns={MOVER_COLUMNS}
      rowKey={(row) => row.symbol} /> :
      <EmptyState title="No stored rows" detail="This section needs stored prices and fundamentals."
        command="python -m niveshdristi data store-yahoo --universe nifty50" />}
  </Card>;
}

function MarketInner() {
  const { marketProfile } = useFundCtx();
  const [market, setMarket] = useState<ExternalMarket | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    getExternalMarket().then((result) => {
      if (active) { setMarket(result); setError(""); }
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : String(cause));
    });
    return () => { active = false; };
  }, [retry]);
  const sectors = Object.entries(market?.sector_performance ?? {})
    .sort((left, right) => right[1] - left[1]);
  return <Shell>
    <div className="nd-page-heading">
      <div><h1>Market</h1><p>Stored market data and read-only quote snapshots.</p></div>
      <Badge tone="warning">UNVERIFIED · POSSIBLY DELAYED</Badge>
    </div>
    <IndicesStrip />
    {error && <ErrorState message={`Market data could not load: ${error}`}
      onRetry={() => setRetry((value) => value + 1)} />}
    {!market && !error && <Card><Skeleton rows={4} /></Card>}
    {market && <>
      <section className="nd-page-grid mb-4">
        <Card className="nd-span-4"><Stat label="Stocks with stored data"
          value={`${market.with_data} / ${market.total}`} detail="Stored universe coverage" /></Card>
        <Card className="nd-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><strong>Data source</strong><p className="m-0 text-sm text-[var(--text-muted)]">{market.source}</p></div>
            <div className="text-sm text-[var(--text-muted)]">Fetched {market.fetched_at ?? "n/a"}</div>
          </div>
        </Card>
        <Card title="Market mood" className="nd-span-12">
          <div className="nd-mood-gauge" title={`${market.market_mood.formula}. Source: ${market.market_mood.source}`}>
            <strong>{market.market_mood.value === null ? "n/a" : `${market.market_mood.value.toFixed(0)} / 100`}</strong>
            <p>{market.market_mood.label} · {market.market_mood.status}</p>
            {market.market_mood.value === null ? <p>n/a · {market.market_mood.fix_command}</p> : <>
              <p>Stored index {market.market_mood.index_symbol}: {market.market_mood.volatility_index_close ?? "n/a"}
                (historical percentile {market.market_mood.volatility_percentile?.toFixed(1) ?? "n/a"})</p>
              <p>Universe breadth: {market.market_mood.advancers ?? "n/a"} advancing / {market.market_mood.decliners ?? "n/a"} declining
                ({market.market_mood.breadth_coverage} of {market.market_mood.universe_size} stored members)</p>
            </>}
            <small>{market.market_mood.formula} · {market.market_mood.source}</small>
          </div>
        </Card>
      </section>
      {market.total === 0 ? <EmptyState title="Market universe is empty"
        detail="Fetch the configured universe to populate movers, activity and sector performance."
        command="python -m niveshdristi data store-yahoo --universe nifty50" /> :
        <section className="nd-page-grid">
          <Movers title="Top gainers" rows={market.top_gainers} />
          <Movers title="Top losers" rows={market.top_losers} />
          <Movers title="Most active" rows={market.most_active} />
          <Movers title="52-week highs" rows={market.fifty_two_week_highs} />
          <Movers title="52-week lows" rows={market.fifty_two_week_lows} />
          <Card title="Sector heatmap" className="nd-span-6">
            {sectors.length ? <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {sectors.map(([sector, change]) => <div key={sector}
                className={`rounded-xl border p-4 ${change >= 0 ? "nd-sector-up" : "nd-sector-down"}`}>
                <span className="text-xs">{sector}</span>
                <strong className="mt-2 block text-lg">{formatSignedPercent(change)}</strong>
                <span className="text-xs">derived from stored 1M returns</span>
              </div>)}
            </div> : <EmptyState title="Sector performance unavailable"
              detail="No stored sector and price data is available yet."
              command="python -m niveshdristi data store-yahoo --universe nifty50" />}
          </Card>
        </section>}
    </>}
    <p className="mt-4 text-xs text-[var(--text-muted)]">Formatting uses {marketProfile?.timezone ?? "market profile time zone unavailable"}.</p>
  </Shell>;
}

export default function MarketPage() { return <MarketInner />; }
