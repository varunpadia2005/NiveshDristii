"use client";

import { ApiErrorBanner } from "@/app/providers";
import { CorrelationNetwork, PortfolioRadar, SectorTreemap } from "@/components/portfolio-visuals";
import { Shell } from "@/components/shell";
import { Card, EmptyState, ErrorState, Skeleton } from "@/components/ui";
import { usePersonalDashboard } from "@/lib/usePersonalDashboard";

export default function PortfolioAnalyticsPage() {
  const { data, error, loading, retry } = usePersonalDashboard();
  return <Shell><ApiErrorBanner />
    <div className="nd-page-heading"><div><h1>Portfolio Analytics</h1>
      <p>Stored personal holdings and price history only.</p></div></div>
    {error && <ErrorState message={error} onRetry={retry} />}
    {loading && !data && <Card><Skeleton rows={5} /></Card>}
    {data?.status === "empty" && <EmptyState title="No imported portfolio"
      detail="Import local holdings and fetch stored prices to build these views." command={data.fix_command} />}
    {data?.status === "ok" && <div className="nd-page-grid">
      <Card title="Sector treemap" className="nd-span-12">
        <SectorTreemap items={data.visuals.treemap} source={data.visuals.source}
          fixCommand={data.fix_command} />
      </Card>
      <Card title="Daily return correlation network" className="nd-span-8">
        <CorrelationNetwork holdings={data.holdings} pairs={data.visuals.correlation_pairs}
          source={data.visuals.source} fixCommand={data.fix_command} />
      </Card>
      <Card title="Portfolio radar" className="nd-span-4">
        <PortfolioRadar radar={data.visuals.radar} fixCommand={data.fix_command} />
      </Card>
    </div>}
  </Shell>;
}
