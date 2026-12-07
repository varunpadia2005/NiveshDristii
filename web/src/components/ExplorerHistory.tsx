"use client";

import { useState } from "react";
import { getExplore, type ExploreResult } from "@/lib/api";
import PriceChart from "@/components/PriceChart";

export default function ExplorerHistory({ symbol, exchange }: { symbol: string; exchange: string }) {
  const [result, setResult] = useState<ExploreResult | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  return <section className="nd-card p-4 mt-3">
    <h2 className="font-semibold">Explorer history — third-party data</h2>
    <p className="text-xs">Not in this fund. Fund positions and signals are unavailable.</p>
    {exchange !== "NSE" ? <p className="text-sm mt-2">BSE history mapping is unavailable; quotes remain separate.</p> :
      <button disabled={loading} className="underline mt-2" onClick={async () => {
        setLoading(true); setError("");
        try { setResult(await getExplore(symbol, "1Y")); }
        catch (e: unknown) { setError(e instanceof Error ? e.message : String(e)); }
        finally { setLoading(false); }
      }}>{loading ? "Loading…" : "Load third-party history"}</button>}
    {error && <p role="alert">{error}</p>}
    {result && <><p className="text-xs mt-2">{result.banner}</p>
      <PriceChart bars={result.bars} currencyCode="" dark={false}
        storageKey={`external-${symbol}`} ariaLabel={`Third-party history for ${symbol}`} /></>}
  </section>;
}
