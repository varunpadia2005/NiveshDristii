"use client";

import { AllocationDonut, PortfolioKpi, ScoreRing, WeightBars } from "@/components/portfolio";
import { Badge, Card } from "@/components/ui";
import { formatMoney } from "@/lib/format";

const SAMPLE_ALLOCATION = [
  { label: "Sample equity", value: 58 },
  { label: "Sample debt", value: 24 },
  { label: "Sample reserve", value: 18 },
];

export default function DesignPreviewPage() {
  if (process.env.NEXT_PUBLIC_DESIGN_PREVIEW !== "1") {
    return <main className="nd-main"><h1>Preview disabled</h1></main>;
  }
  return <main className="nd-main">
    <div className="nd-state nd-state-error mb-4" role="alert">
      <strong>SAMPLE DATA, layout preview only</strong>
      <p>These invented examples are not connected to a portfolio, API, or data store.</p>
    </div>
    <header className="nd-page-heading"><div><h1>My Portfolio · preview</h1>
      <p>SampleCo Aurora · DEMO-A1</p></div><Badge>DEMO ONLY</Badge></header>
    <div className="nd-portfolio-kpi-grid">
      <PortfolioKpi title="Sample value · not real" value={formatMoney(123456)} tone="blue" />
      <PortfolioKpi title="Sample cash · not real" value={formatMoney(12000)} tone="green" />
      <PortfolioKpi title="Sample annual income · not real" value={formatMoney(2400)} tone="purple" />
      <PortfolioKpi title="Sample health" value={<ScoreRing score={72} label="Preview only" size={78} />} tone="teal" />
    </div>
    <div className="nd-dashboard-grid mt-4">
      <Card title="Sample allocation"><AllocationDonut rows={SAMPLE_ALLOCATION} /></Card>
      <Card title="Sample class targets"><WeightBars rows={SAMPLE_ALLOCATION.map((row) => ({
        label: row.label, actual: row.value, target: 33,
      }))} /></Card>
      <Card title="Invented holding · DEMO-A1"><p>This sample ticker-like label is not a real security.</p></Card>
    </div>
  </main>;
}
