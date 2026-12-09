"use client";

import { useEffect, useState } from "react";
import { getNamesStatus, getOverview, type FundOverview } from "@/lib/api";
import { useFundCtx } from "@/app/providers";
import { Shell } from "@/components/shell";
import { Badge, Card, EmptyState, ErrorState, Skeleton } from "@/components/ui";
import { usePersonalDashboard } from "@/lib/usePersonalDashboard";
import { formatMoney, formatNumber } from "@/lib/format";
import { useMotion, type MotionMode } from "@/lib/motion";
import { useAuthConfigured } from "@/components/auth/AuthGate";

const GUIDE = [
  ["Dashboard", "Private imported holdings, stored prices, local goals and rule-based status"],
  ["Market", "Stored market movers, index quotes and sector returns"],
  ["Screener", "Filter the stored universe; missing fields remain n/a"],
  ["Explorer", "Company search, third-party daily history and fundamentals"],
  ["Stock", "Quote, company tabs and any separate fund context"],
  ["Watchlist", "Fund symbols and the local external watchlist"],
  ["Paper views", "Simulated ledger, fills, holdings and P&L"],
];
type NamesStatus = Awaited<ReturnType<typeof getNamesStatus>>;

export default function SettingsPage() {
  const motion = useMotion();
  const authConfigured = useAuthConfigured();
  const { data: personal, error: personalError, loading: personalLoading,
    retry: retryPersonal } = usePersonalDashboard();
  const { fund } = useFundCtx();
  const [overview, setOverview] = useState<FundOverview | null>(null);
  const [overviewError, setOverviewError] = useState("");
  const [names, setNames] = useState<NamesStatus | null>(null);
  const [namesError, setNamesError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    if (fund) getOverview(fund).then((value) => {
      if (active) { setOverview(value); setOverviewError(""); }
    }).catch((cause: unknown) => {
      if (active) setOverviewError(cause instanceof Error ? cause.message : String(cause));
    });
    getNamesStatus().then((value) => {
      if (active) { setNames(value); setNamesError(""); }
    }).catch((cause: unknown) => {
      if (active) setNamesError(cause instanceof Error ? cause.message : String(cause));
    });
    return () => { active = false; };
  }, [fund, retry]);
  return <Shell>
    <div className="nd-page-heading"><div><h1>Settings &amp; about</h1>
      <p>Data provenance, limitations and local workflow.</p></div>
      <Badge>READ ONLY</Badge></div>
    {overviewError && <ErrorState message={`Fund overview unavailable: ${overviewError}`}
      onRetry={() => setRetry((value) => value + 1)} />}
    {overview?.banner && <div className="nd-state mb-3">{overview.banner}</div>}
    {overview?.rates_banner && <div className="nd-state nd-state-error mb-3">{overview.rates_banner}</div>}
    <div className="nd-page-grid">
      <Card title="Animations" className="nd-span-6">
        <fieldset className="nd-motion-options">
          <legend>Motion preference</legend>
          {(["full", "reduced", "off"] as const).map((mode: MotionMode) =>
            <label key={mode}>
              <input type="radio" name="motion" value={mode} checked={motion.mode === mode}
                onChange={() => motion.setMode(mode)} />
              <span>{mode[0].toUpperCase() + mode.slice(1)}</span>
            </label>)}
        </fieldset>
        <p className="mb-0 text-sm text-[var(--text-muted)]">The initial choice follows your operating-system motion preference. This setting is stored in this browser on this device.</p>
      </Card>
      <Card title="Data rules" className="nd-span-6">
        <p>Fund numbers come from the selected ledger and stored snapshot frames. External Explorer data is separate and never changes fund calculations.</p>
        <p className="mb-0">The dashboard endpoint is GET-only, answers only on loopback with Host and Origin checks, and reads local user files. LAN mode returns 404.</p>
      </Card>
      <Card title="Local app lock" className="nd-span-6">
        {!authConfigured && <p><a className="nd-primary-button inline-block no-underline" href="/set-passcode">Set passcode</a></p>}
        <p>How the lock works: this is a convenience lock for this device, not encryption. Anyone with access to the files can reset it with <code>python -m niveshdristi auth reset</code>.</p>
        <p className="mb-0">Lock files live under <code>NDR_USER_DATA_DIR</code>, or <code>%LOCALAPPDATA%\NiveshDristi\user</code> on Windows.</p>
      </Card>
      <Card title="Personal portfolio settings · read only" className="nd-span-6">
        {personalError ? <ErrorState message={personalError} onRetry={retryPersonal} /> :
          personalLoading || !personal ? <Skeleton rows={5} /> : <div className="grid gap-2 text-sm">
            <p>Display name: <strong>{personal.user.display_name}</strong></p>
            <p>Benchmark: <strong>{personal.settings.benchmark_symbol}</strong></p>
            <p>Risk-free rate: <strong>{formatNumber(personal.settings.risk_free_rate_annual_pct)}% annual</strong></p>
            <p>Cash balance: <strong>{formatMoney(personal.settings.cash_balance)}</strong></p>
            <p>Long-term tax rate: <strong>{formatNumber(personal.settings.ltcg_tax_rate_pct)}%</strong> · short-term: <strong>{formatNumber(personal.settings.short_term_tax_rate_pct)}%</strong></p>
            <p>Holding-period threshold: <strong>{formatNumber(personal.settings.ltcg_holding_days)} days</strong></p>
            <p>Asset-class targets: <code>{JSON.stringify(personal.settings.asset_class_targets)}</code></p>
            <p>Local files (under %LOCALAPPDATA%\NiveshDristi\user): <code>{personal.settings.settings_file}</code>, <code>{personal.settings.analysis_policy_file}</code>, <code>{personal.settings.manual_prices_file}</code>, <code>{personal.settings.goals_file}</code>, <code>{personal.settings.asset_class_mapping_file}</code></p>
            <p>Values can be edited locally in these files; the dashboard API has no write method.</p>
          </div>}
      </Card>
      <Card title="Company-name provenance" className="nd-span-6">
        {namesError ? <ErrorState message={`Name status unavailable: ${namesError}`}
          onRetry={() => setRetry((value) => value + 1)} /> : !names ? <Skeleton rows={3} /> : names.stored ? <>
          <p>{names.meta?.merged_total ?? 0} names · retrieved {names.meta?.retrieved_at ?? "not available"}</p>
          <div className="grid gap-2">{Object.entries(names.meta?.sources ?? {}).map(([source, details]) =>
            <p key={source} className="m-0 text-sm">{source} · {details.rows ?? 0} rows · {details.url ?? "source URL not available"}</p>)}</div>
        </> : <EmptyState title="No local name index"
          detail={names.hint ?? "Refresh company names before using company search."}
          command="python -m niveshdristi data names refresh" />}
      </Card>
      <Card title="Synthetic demo data" className="nd-span-6">
        <p className="mb-0">Synthetic tickers are labelled as demonstrations and do not identify real companies.</p>
      </Card>
      <Card title="Page guide" className="nd-span-6">
        {GUIDE.map(([page, explanation]) => <div key={page}
          className="border-b border-[var(--border-card)] py-2 last:border-0">
          <strong>{page}</strong><p className="m-0 text-sm text-[var(--text-muted)]">{explanation}</p>
        </div>)}
      </Card>
    </div>
  </Shell>;
}
