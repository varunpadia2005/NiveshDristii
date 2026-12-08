"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Activity, ArrowLeftRight, BarChart3, Globe2, LayoutDashboard,
  ListChecks, Moon, Search, Settings, Sparkles, Sun, Wallet,
} from "lucide-react";
import { ApiError, getHealth, getOverview, searchNames,
  type FundOverview, type HealthStatus, type NameHit } from "@/lib/api";
import { useFundCtx } from "@/app/providers";
import { Badge, ErrorState } from "@/components/ui";

const NAV = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/market", label: "Market", icon: Globe2 },
  { href: "/screener", label: "Screener", icon: Search },
  { href: "/explorer", label: "Explorer", icon: Activity },
  { href: "/stock", label: "Stocks", icon: BarChart3 },
  { href: "/watchlist", label: "Watchlist", icon: ListChecks },
  { href: "/holdings", label: "Holdings", icon: Wallet },
  { href: "/orders", label: "Orders", icon: ArrowLeftRight },
  { href: "/trades", label: "Trades", icon: ArrowLeftRight },
  { href: "/pnl", label: "P&L", icon: Activity },
  { href: "/paper", label: "Paper Fund", icon: ListChecks },
  { href: "/signals", label: "Signals", icon: Sparkles },
  { href: "/backtest", label: "Backtest", icon: BarChart3 },
  { href: "/settings", label: "Settings", icon: Settings },
];
const MOBILE = ["/", "/market", "/screener", "/watchlist", "/paper"];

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
  return <select aria-label="Select fund" className="nd-button" value={fund ?? ""}
    onChange={(event) => setFund(event.target.value)}>
    {funds.map((item) => <option key={item} value={item}>{item}</option>)}
  </select>;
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

export function AppShell({ children }: { children: React.ReactNode }) {
  useThemeInit();
  const pathname = usePathname();
  const { fund } = useFundCtx();
  const { error } = useOverview(fund);
  const paperMode = ["/holdings", "/orders", "/trades", "/pnl", "/paper"]
    .some((path) => pathname === path || pathname.startsWith(`${path}/`));
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<NameHit[]>([]);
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
    const controller = new AbortController();
    const timer = setTimeout(() => searchNames(query.trim(), 10, controller.signal)
      .then((result) => { if (!controller.signal.aborted) setHits(result.results); })
      .catch(() => { if (!controller.signal.aborted) setHits([]); }), 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query]);
  return <div className="min-h-screen">
    <header className="nd-topbar">
      <Link className="nd-brand" href="/">NiveshDristi</Link>
      <span className="hidden sm:inline-flex"><Badge>RESEARCH</Badge></span>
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
      <div className="hidden md:block"><FundSelector /></div>
      <DataStatus health={health} />
      {health?.market_state && <span className="hidden xl:inline-flex">
        <Badge tone={health.market_state === "Market closed" ? "neutral" : "positive"}>
          {health.market_state}
        </Badge>
      </span>}
      <ThemeToggle />
    </header>
    <div className="nd-shell-grid">
      <aside className="nd-sidebar" aria-label="Primary navigation">
        <nav>{NAV.map((item) => {
          const Icon = item.icon;
          const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          return <Link key={item.href} href={item.href} className="nd-nav-link"
            aria-current={active ? "page" : undefined}>
            <Icon size={17} aria-hidden="true" /><span>{item.label}</span>
          </Link>;
        })}</nav>
        <p className="mt-6 px-3 text-xs text-[var(--text-muted)]">Educational research only · stored data</p>
      </aside>
      <main className="nd-main">
        {paperMode && <div className="nd-paper-banner" role="status">
          SIMULATED / PAPER · Ledger display only; not brokerage holdings or orders.
        </div>}
        {error && <ErrorState message={`${error.error}. ${error.hint}`} />}
        {children}
      </main>
    </div>
    <nav className="nd-mobile-nav" aria-label="Quick navigation">
      {NAV.filter((item) => MOBILE.includes(item.href)).map((item) => {
        const Icon = item.icon;
        return <Link key={item.href} href={item.href}
          aria-current={pathname === item.href ? "page" : undefined}>
          <Icon size={18} aria-hidden="true" /><span>{item.label}</span>
        </Link>;
      })}
    </nav>
  </div>;
}

export const Shell = AppShell;
