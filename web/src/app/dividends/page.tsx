"use client";

import { ApiErrorBanner } from "@/app/providers";
import { Shell } from "@/components/shell";
import { Badge, Card, EmptyState, ErrorState, Skeleton } from "@/components/ui";
import { usePersonalDashboard } from "@/lib/usePersonalDashboard";
import { formatMoney, formatNumber } from "@/lib/format";

export default function DividendsPage() {
  const { data, error, loading, retry } = usePersonalDashboard();
  const maximum = Math.max(0, ...((data?.dividends.months ?? []).map((row) => row.estimate ?? 0)));
  const dailyHistory = data?.dividends.daily_history ?? [];
  const daysByMonth = new Map<number, Array<{ day: number; amount: number }>>();
  dailyHistory.forEach((event) => {
    const date = new Date(`${event.date}T00:00:00`);
    const month = date.getMonth() + 1;
    daysByMonth.set(month, [...(daysByMonth.get(month) ?? []), { day: date.getDate(), amount: event.amount }]);
  });
  const historyMaximum = Math.max(0, ...dailyHistory.map((event) => event.amount));
  return <Shell><ApiErrorBanner />
    <div className="nd-page-heading"><div><h1>Dividend & Yield</h1><p>Stored dividend actions only; estimates are not guaranteed.</p></div>
      <Badge tone="warning">ESTIMATE</Badge></div>
    {error && <ErrorState message={error} onRetry={retry} />}
    {loading && !data && <Card><Skeleton rows={5} /></Card>}
    {data?.status === "empty" && <EmptyState title="No portfolio dividends" detail="Import holdings to calculate income from stored actions." command={data.fix_command} />}
    {data?.status === "ok" && <div className="nd-page-grid">
      <Card title="Projected annual income" className="nd-span-4">
        <strong className="text-2xl" title="Sum of stored dividend events over the trailing year × current units. Source: local stored corporate-action history.">{formatMoney(data.dividends.annual_estimate)}</strong>
        <p>{data.dividends.label}</p><p>Average portfolio yield: {formatNumber(data.kpis.average_yield_pct)}%</p>
      </Card>
      <Card title="Monthly estimate · next 12 months" className="nd-span-8">
        <div className="nd-dividend-bars" aria-label="Monthly dividend estimate">
          {data.dividends.months.map((row) => <div key={row.month} title={formatMoney(row.estimate)}>
            <span style={{ height: `${maximum ? Math.max(2, row.estimate ?? 0) / maximum * 100 : 2}%` }} />
            <small>{new Intl.DateTimeFormat("en", { month: "short" }).format(new Date(2020, row.month - 1, 1))}</small>
          </div>)}
        </div>
        <p className="text-xs">Estimated from the last 12 months of stored history, not guaranteed.</p>
      </Card>
      <Card title="Next known payout dates" className="nd-span-6">
        {data.dividends.next_payouts.length ? data.dividends.next_payouts.map((item) =>
          <p key={`${item.symbol}-${item.date}`}>{item.date} · {item.symbol} · {item.source}</p>) :
          <EmptyState title="No stored payout date"
            detail="A future date is shown only when present in stored corporate-action history."
            command={data.dividends.fix_command} />}
      </Card>
      <Card title="Stored dividend history heatmap" className="nd-span-12">
        <p title="Day cells are stored dividend event dates; monthly totals sum stored event amounts × current units.">
          Estimate from stored history, not guaranteed. No event dates are projected.
        </p>
        {dailyHistory.length ? <div className="nd-dividend-calendar">
          {data.dividends.months.map((month) => {
            const events = daysByMonth.get(month.month) ?? [];
            const storedTotal = events.reduce((sum, event) => sum + event.amount, 0);
            return <section key={month.month} title={`Stored event total: ${storedTotal}; source: local stored corporate-action history`}>
              <strong>{new Intl.DateTimeFormat("en", { month: "short" }).format(new Date(2020, month.month - 1, 1))}</strong>
              <div className="nd-dividend-days">{events.length ? events.map((event) => <span key={event.day}
                title={`${event.day}: ${formatMoney(event.amount)} from stored dividend event history`}
                style={{ opacity: historyMaximum ? 0.45 + event.amount / historyMaximum * 0.55 : 1 }}>
                {event.day}</span>) : <small>No stored event dates</small>}</div>
              <small>{storedTotal ? formatMoney(storedTotal) : "n/a"}</small>
            </section>;
          })}
        </div> : <EmptyState title="No stored dividend dates"
          detail="The local price store has no usable day-level dividend history yet."
          command="python -m niveshdristi data store-yahoo --universe nifty50" />}
      </Card>
      <Card title="Data refresh" className="nd-span-6">
        <p>Dividend history is sourced from locally stored Yahoo Finance data and is unverified.</p>
        {data.kpis.projected_annual_income === null && <code>{data.dividends.fix_command}</code>}
      </Card>
    </div>}
  </Shell>;
}
