"use client";

// P20-WEB S3f: Market Overview — honest unavailable panels.
import { useEffect, useState } from "react";
import { getExternalMarket, getOverview, type ExternalMarket, type ScreenerRow } from "@/lib/api";
import { useFundCtx } from "@/app/providers";
import { Shell } from "@/components/shell";
import { ApiErrorBanner } from "@/app/providers";
import IndicesStrip from "@/components/IndicesStrip";

const PANELS = ["benchmark index", "bank index", "volatility index",
                "sector heatmap", "institutional flows",
                "regime state (needs aux frames not in snapshots)"];

function MarketInner() {
  const { fund } = useFundCtx();
  const [ov, setOv] = useState<Awaited<ReturnType<typeof getOverview>> | null>(
    null);
  const [err, setErr] = useState<string | null>(null);
  const [external, setExternal] = useState<ExternalMarket | null>(null);
  useEffect(() => { getExternalMarket().then(setExternal).catch((cause) =>
    setErr(`External market data unavailable: ${String(cause)}`)); }, []);
  useEffect(() => {
    if (!fund) return;
    getOverview(fund).then(setOv).catch(
      (e) => setErr(`${e.error} — ${e.hint}`));
  }, [fund]);
  return (
    <Shell>
      <ApiErrorBanner />
      <h1 className="text-xl font-semibold mb-1">Market Overview</h1>
      <IndicesStrip />
      <p className="text-xs">{external?.with_data ?? 0} of {external?.total ?? 0} stocks have stored data ·
        {" "}Yahoo Finance via yfinance, unverified, possibly delayed · fetched at{" "}
        {external?.fetched_at ?? "not available"}</p>
      {!external?.total && <p className="nd-card p-3">Market movers not available. Run{" "}
        <code>nd data store-yahoo --universe nifty50</code>.</p>}
      {external && [
        ["Top gainers", external.top_gainers], ["Top losers", external.top_losers],
        ["Most active", external.most_active],
        ["52-week highs", external.fifty_two_week_highs],
        ["52-week lows", external.fifty_two_week_lows],
      ].map(([title, rows]) => <section className="nd-card p-3 mt-2" key={title as string}>
        <h2>{title as string}</h2>
        {!(rows as ScreenerRow[]).length ? <p>not available</p> :
          (rows as ScreenerRow[]).map((row) => <p key={row.symbol}>
            {row.symbol} · price {row.price ?? "n/a"} · change{" "}
            {row.change_pct ?? "n/a"}% · volume {row.volume ?? "n/a"}
          </p>)}
      </section>)}
      {external && <section className="nd-card p-3 mt-2"><h2>Sector performance</h2>
        {!Object.keys(external.sector_performance).length ? <p>not available</p> :
          Object.entries(external.sector_performance).map(([sector, value]) =>
            <p key={sector}>{sector}: {value.toFixed(2)}% (derived 1M return)</p>)}
      </section>}
      {err && <div className="nd-badge-neg">{err}</div>}
      {!ov ? (
        <div className="nd-card p-6 animate-pulse text-sm">Loading…</div>
      ) : (
        <>
          {ov.banner && <div className="nd-badge-caution !block rounded-xl p-3 mb-3 text-sm">{ov.banner}</div>}
          <div className="nd-card p-4 text-sm mb-4">
            Last data session: {ov.as_of}
          </div>
          {PANELS.map((p) => (
            <div key={p} className="nd-card p-3 text-sm mb-2">
              {p} — unavailable: no verified data source
            </div>
          ))}
          <div className="text-xs mt-2" style={{ color: "var(--text-muted)" }}>
            as-of: {ov.as_of} · {ov.market_labels.market_name}
          </div>
        </>
      )}
    </Shell>
  );
}

export default function MarketPage() {
  return <MarketInner />;
}
