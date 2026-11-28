"use client";

// WEB-FEAT-1 S2 perf test page (NOT linked in the product nav; used only
// by the Playwright performance check). 2,000 synthetic-labelled bars.
import { useEffect, useMemo, useState } from "react";
import PriceChart from "@/components/PriceChart";

export default function PerfTestPage() {
  const [dark, setDark] = useState(false);
  const bars = useMemo(() => {
    const out = [];
    for (let i = 0; i < 2000; i++) {
      const base = 100 + i * 0.01;
      out.push({
        date: new Date(2020, 0, 1 + i).toISOString().slice(0, 10),
        open: base, high: base + 1, low: base - 1, close: base + 0.5,
        volume: 1000000,
      });
    }
    return out;
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);
  return (
    <div style={{ padding: 20 }}>
      <button onClick={() => setDark((d) => !d)}>toggle theme</button>
      <PriceChart bars={bars} currencyCode="INR" dark={dark}
        storageKey="perf" ariaLabel="performance test chart" />
    </div>
  );
}
