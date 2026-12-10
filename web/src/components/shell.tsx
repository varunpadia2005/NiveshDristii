"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Activity, ArrowLeftRight, BarChart3, Bell, BriefcaseBusiness, ChartNoAxesCombined,
  Flag, Globe2, LayoutDashboard, ListChecks, Moon, Newspaper, ReceiptText,
  LockKeyhole, Scale, Search, Settings, Sparkles, Sun, Wallet, WalletCards,
} from "lucide-react";
import { ApiError, getHealth, getOverview, searchNames,
  type FundOverview, type HealthStatus, type NameHit } from "@/lib/api";
import { useFundCtx } from "@/app/providers";
import { Badge, ErrorState } from "@/components/ui";
import { useAuthConfigured } from "@/components/auth/AuthGate";
import { Drawer } from "@/components/portfolio";
import { usePersonalDashboard } from "@/lib/usePersonalDashboard";
import { formatMarketDate } from "@/lib/format";

const NAV = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/rebalance", label: "Smart Rebalance", icon: Scale },
  { href: "/dividends", label: "Dividend & Yield", icon: WalletCards },
  { href: "/goals", label: "Goals & Milestones", icon: Flag },
  { href: "/time-machine", label: "Time Machine", icon: Activity },
  { href: "/portfolio-analytics", label: "Portfolio Analytics", icon: BarChart3 },
  { href: "/stress", label: "Stress Simulator", icon: ChartNoAxesCombined },
  { href: "/tax", label: "Tax Harvest (LTCG)", icon: ReceiptText },
  { href: "/market", label: "Market Insights", icon: Globe2 },
  { href: "/paper", label: "Paper · SIMULATED", icon: BriefcaseBusiness },
  { href: "/settings", label: "Settings", icon: Settings },
];
const MARKET_PATHS = ["/market", "/screener", "/explorer", "/watchlist"];
const MARKET_LINKS = [
  ["/market", "Market"], ["/screener", "Screener"],
  ["/explorer", "Explorer"], ["/watchlist", "Watchlist"],
] as const;
const PAPER_LINKS = [
  ["/paper", "Paper Fund"], ["/holdings", "Holdings"], ["/orders", "Orders"],
  ["/trades", "Trades"], ["/pnl", "P&L"], ["/signals", "Signals"],
  ["/backtest", "Backtest"],
] as const;
const PAPER_PATHS = PAPER_LINKS.map(([path]) => path);
const MOBILE = ["/", "/rebalance", "/dividends", "/market", "/paper", "/time-machine", "/portfolio-analytics"];
const PORTFOLIO_PATHS = ["/", "/rebalance", "/dividends", "/goals", "/stress", "/tax", "/time-machine", "/portfolio-analytics"];

function useOverview(fund: string | null) {
  const [overview, setOverview] = useState<FundOverview | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  useEffect(() => {
    if (!fund) return;
    getOverview(fund).then((data) => { setOverview(data); setError(null); })
      .catch((cause: unknown) => {
        setOverview(null);
        setError(cause instanceof ApiError
          ? cause : new ApiError(0, String(cause), ""));
      });
  }, [fund]);
  return { overview, error };
}

export function ThemeToggle() {
  const [dark, setDark] = useState(false);
  useEffect(() => setDark(document.documentElement.classList.contains("dark")), []);
  const toggle = () => {
    const next = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("nd-theme", next ? "dark" : "light");
    setDark(next);
  };
  return <button type="button" className="nd-button" aria-label={`Switch to ${dark ? "light" : "dark"} theme`}
    onClick={toggle}>{dark ? <Sun size={17} /> : <Moon size={17} />}</button>;
}

function useThemeInit() {
  useEffect(() => {
    const saved = localStorage.getItem("nd-theme");
    const dark = saved ? saved === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
    document.documentElement.classList.toggle("dark", dark);
  }, []);
}

function FundSelector() {
  const { fund, setFund, funds } = useFundCtx();
  return <select aria-label="Select simulated fund" className="nd-button" value={fund ?? ""}
    onChange={(event) => setFund(event.target.value)}>
    {funds.map((item) => <option key={item} value={item}>{item}</option>)}
  </select>;
}

function BrandMark() {
  return <svg className="nd-brand-mark" viewBox="0 0 40 40" aria-hidden="true">
    <rect x="1" y="1" width="38" height="38" rx="13" fill="var(--accent)" />
    <path d="M8 21c3.5-6 8-9 12-9s8.5 3 12 9c-3.5 6-8 9-12 9s-8.5-3-12-9Z"
      fill="none" stroke="var(--accent-contrast)" strokeWidth="2" />
    <circle cx="20" cy="21" r="3.2" fill="var(--accent-contrast)" />
  </svg>;
}

function DataStatus({ health }: { health: HealthStatus | null }) {
  const state = health?.feed.state ?? "unavailable";
  const tone = state === "running recently" ? "positive" :
    state === "stale" ? "warning" : "negative";
  return <details className="nd-status-details">
    <summary><Badge tone={tone}>DATA · {state.toUpperCase()}</Badge></summary>
    <div className="nd-status-popover">
      <strong>Data status</strong>
      <p>{health?.market_state ?? "Market status unavailable"}</p>
      <p>Quote snapshot: {health?.live_snapshot_age_s ?? "n/a"} s · {health?.live_symbol_count ?? 0} symbols</p>
      <p>Stored stock data: {health?.stock_data_age_s ?? "n/a"} s old</p>
      <p>Feed: {health?.feed.age_s ?? "n/a"} s old · retry in {health?.feed.next_retry_s ?? "n/a"} s</p>
      <p>Last feed error: {health?.feed.last_error ?? "none reported"}</p>
    </div>
  </details>;
}

function activePrimary(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  if (href === "/market") return MARKET_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
  if (href === "/paper") return PAPER_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AppShell({ children }: { children: React.ReactNode }) {
  useThemeInit();
  const pathname = usePathname();
  const authConfigured = useAuthConfigured();
  const { fund } = useFundCtx();
  const { error } = useOverview(fund);
  const { data: personal } = usePersonalDashboard();
  const paperMode = PAPER_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
  const portfolioMode = PORTFOLIO_PATHS.includes(pathname);
  const marketMode = MARKET_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<NameHit[]>([]);
  const [importOpen, setImportOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  useEffect(() => {
    let active = true;
    const load = () => getHealth().then((value) => { if (active) setHealth(value); })
      .catch(() => { if (active) setHealth(null); });
    void load();
    const timer = setInterval(load, 5000);
    return () => { active = false; clearInterval(timer); };
  }, []);
  useEffect(() => {
    if (!query.trim()) { setHits([]); return; }
    const normalized = query.trim().toLowerCase();
    const localHits = (personal?.holdings ?? []).filter((row) =>
      row.symbol.toLowerCase().includes(normalized) ||
      (row.name ?? "").toLowerCase().includes(normalized),
    ).map((row) => ({
      ticker: row.symbol, name: row.name ?? row.symbol,
      exchange: "LOCAL", source: "personal portfolio",
    }));
    const controller = new AbortController();
    const timer = setTimeout(() => searchNames(query.trim(), 10, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        const merged = [...localHits, ...result.results.filter((remote) =>
          !localHits.some((local) => local.ticker === remote.ticker))];
        setHits(merged.slice(0, 10));
      })
      .catch(() => { if (!controller.signal.aborted) setHits(localHits); }), 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, personal]);
  const notificationProblem = !health || health.feed.state !== "running recently" ||
    Boolean(health.feed.last_error) || Boolean(personal?.insights.length);
  return <div className="min-h-screen">
    <header className="nd-topbar">
      <Link className="flex shrink-0 items-center gap-2 text-inherit no-underline" href="/">
        <BrandMark /><span><strong className="block leading-tight">NiveshDristi</strong>
          <span className="nd-brand-tagline">निवेश दृष्टि</span></span>
      </Link>
      <div className="nd-search">
        <Search size={15} className="nd-search-icon" aria-hidden="true" />
        <input role="combobox" aria-label="Search symbols" aria-expanded={hits.length > 0}
          aria-controls="nd-search-results" placeholder="Search companies or symbols"
          value={query} onChange={(event) => setQuery(event.target.value)} />
        {query && hits.length > 0 && <div id="nd-search-results" role="listbox" className="nd-search-results">
          {hits.map((hit) => <Link role="option" key={hit.ticker}
            href={`/stock/${encodeURIComponent(hit.ticker)}`} onClick={() => setQuery("")}>
            <span>{hit.name}</span><code>{hit.ticker}</code>
          </Link>)}
        </div>}
      </div>
      <button type="button" className="nd-import-status" onClick={() => setImportOpen(true)}>
        <Badge tone={personal?.portfolio.freshness === "LIVE" ? "positive" : "warning"}>
          {personal?.portfolio.freshness ?? "LOCAL"}</Badge>
        <span>{personal?.portfolio.name
          ? `${personal.portfolio.name} · ${personal.portfolio.source_file ?? "file unavailable"} · ${personal.portfolio.row_count} rows · ${personal.portfolio.updated_seconds_ago === null ? "age unavailable" : `updated ${personal.portfolio.updated_seconds_ago}s ago`}`
          : "No import status available"}</span>
      </button>
      <button type="button" className="nd-button relative" aria-label="Notifications"
        onClick={() => setNotificationsOpen(true)}>
        <Bell size={17} aria-hidden="true" />{notificationProblem && <span className="nd-notification-dot absolute right-2 top-2" />}
      </button>
      <span className="hidden xl:inline text-sm">{personal?.user.display_name ?? "Investor"}</span>
      <span className="grid size-9 place-items-center rounded-full bg-[var(--accent)] text-sm font-bold text-[var(--accent-contrast)]" aria-label={`${personal?.user.display_name ?? "Investor"} avatar`}>
        {(personal?.user.display_name ?? "Investor").slice(0, 1).toUpperCase()}</span>
      <DataStatus health={health} />
      {authConfigured ? <button type="button" className="nd-button" aria-label="Lock now"
        onClick={() => window.dispatchEvent(new Event("nd-lock"))}>
        <LockKeyhole size={17} aria-hidden="true" /><span className="sr-only">Lock now</span>
      </button> : <Link className="nd-button inline-flex items-center gap-2 no-underline"
        href={`/set-passcode?returnTo=${encodeURIComponent(pathname)}`}>
        <LockKeyhole size={17} aria-hidden="true" />Set passcode
      </Link>}
      {health?.market_state && <span className="hidden 2xl:inline-flex">
        <Badge tone={health.market_state === "Market closed" ? "neutral" : "positive"}>
          {health.market_state}
        </Badge>
      </span>}
      <ThemeToggle />
    </header>
    <nav className="nd-primary-tabs" aria-label="Portfolio sections">
      {NAV.map((item) => {
        const Icon = item.icon;
        const active = activePrimary(pathname, item.href);
        return <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined}>
          <Icon size={16} aria-hidden="true" /> {item.label}
        </Link>;
      })}
    </nav>
    {(marketMode || paperMode) && <nav className="nd-subtabs" aria-label={paperMode ? "Paper screens" : "Market insight screens"}>
      {(paperMode ? PAPER_LINKS : MARKET_LINKS).map(([href, label]) => <Link key={href} href={href}
        aria-current={pathname === href ? "page" : undefined}>{label}</Link>)}
    </nav>}
    <main className="nd-main">
      {portfolioMode && <div className="nd-education-banner" role="note">
        Educational analysis from transparent rules, not registered investment advice. Past data does not predict returns. Verify before acting.
      </div>}
      {paperMode && <div className="nd-paper-banner" role="status">
        SIMULATED / PAPER · Ledger display only; not brokerage holdings or orders.
      </div>}
      {error && <ErrorState message={`${error.error}. ${error.hint}`} />}
      {children}
    </main>
    <nav className="nd-mobile-nav" aria-label="Quick navigation">
      {NAV.filter((item) => MOBILE.includes(item.href)).map((item) => {
        const Icon = item.icon;
        const active = activePrimary(pathname, item.href);
        return <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined}>
          <Icon size={18} aria-hidden="true" /><span>{item.label}</span>
        </Link>;
      })}
    </nav>
    <Drawer title="Import holdings" open={importOpen} onClose={() => setImportOpen(false)}>
      <p>Preview the local file before importing. The web API does not upload or write personal holdings.</p>
      {personal?.portfolio.name && <div className="nd-state mb-4">
        <strong>{personal.portfolio.name} · {personal.portfolio.freshness}</strong>
        <p>Source file: {personal.portfolio.source_file ?? "not available"} · {personal.portfolio.row_count} rows</p>
        <p>Imported: {formatMarketDate(personal.portfolio.imported_at)}</p>
        <p>Market data {personal.portfolio.updated_seconds_ago === null
          ? "age unavailable" : `updated ${personal.portfolio.updated_seconds_ago}s ago`}</p>
      </div>}
      <h3 className="font-semibold">Preview command</h3>
      <pre className="nd-command">python -m niveshdristi portfolio import "&lt;path-to-your-holdings.csv&gt;" --preview</pre>
      <h3 className="font-semibold">Open the local uploader</h3>
      <a className="nd-primary-button inline-block no-underline" href="http://127.0.0.1:8501" target="_blank" rel="noreferrer">Open Streamlit importer</a>
    </Drawer>
    <Drawer title="Notifications" open={notificationsOpen} onClose={() => setNotificationsOpen(false)}>
      {notificationProblem && <ErrorState message={health?.feed.last_error ?? "Feed status unavailable, stale, or has rule-based items to review."} />}
      {personal?.insights.length ? <div className="grid gap-3">{personal.insights.map((item, index) =>
        <article key={`${String(item.rule_id)}-${index}`} className="nd-insight-card">
          <strong>{String(item.title ?? "Portfolio review")}</strong>
          <p>{String(item.reason ?? "Rule details unavailable")}</p>
          <small>{String(item.rule_id ?? "rule id unavailable")}</small>
        </article>)}
      </div> : <p>No crossed user triggers or stored event dates.</p>}
      <p className="text-sm text-[var(--text-muted)]">No external service or language model is used for portfolio insights.</p>
    </Drawer>
  </div>;
}

export const Shell = AppShell;
