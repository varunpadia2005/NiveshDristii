"use client";

import { useEffect, useState } from "react";
import { getExternalStock, type ExternalStock } from "@/lib/api";
import { useFundCtx } from "@/app/providers";
import { formatMoney, formatSignedPercent } from "@/lib/format";
import { useLiveQuotes } from "@/lib/useLiveQuotes";
import { Badge, Card, PriceChange, Sparkline } from "@/components/ui";

const INDICES = [
  ["Benchmark index", "^NSEI"], ["Broad market index", "^BSESN"],
  ["Banking index", "^NSEBANK"],
] as const;

export default function IndicesStrip() {
  const { marketProfile } = useFundCtx();
  const { data, error, age } = useLiveQuotes(INDICES.map(([, symbol]) => symbol));
  const [histories, setHistories] = useState<Record<string, ExternalStock | null>>({});
  useEffect(() => {
    let active = true;
    Promise.all(INDICES.map(async ([, symbol]) => {
      try { return [symbol, await getExternalStock(symbol)] as const; }
      catch { return [symbol, null] as const; }
    })).then((entries) => { if (active) setHistories(Object.fromEntries(entries)); });
    return () => { active = false; };
  }, []);
  return <section className="grid gap-3 md:grid-cols-3 mb-5" aria-label="Market indices">
    {INDICES.map(([name, symbol]) => {
      const quote = data?.quotes.find((item) => item.symbol === symbol);
      const bars = histories[symbol]?.history.bars ?? [];
      const change = quote?.change_pct ?? null;
      return <Card key={symbol} className="!p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold">{name}</span>
          <Badge tone="warning">{quote?.freshness_label ?? "DELAYED"}</Badge>
        </div>
        <div className="mt-3 flex items-end justify-between gap-4">
          <div>
            <strong className="text-2xl">{formatMoney(quote?.last, marketProfile)}</strong>
            <div className="mt-1"><PriceChange value={change}>
              {formatSignedPercent(change)}
            </PriceChange></div>
          </div>
          <Sparkline values={bars.map((bar) => bar.close)} label={`${name} stored history`} />
        </div>
        <p className="mt-3 mb-0 text-xs text-[var(--text-muted)]">
          {quote?.error || error || data?.market_state || "Quote not available"} · updated {age ?? "n/a"}s ago
        </p>
      </Card>;
    })}
  </section>;
}
