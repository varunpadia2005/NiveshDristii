// P20-WEB S2: typed API client. The API is GET-only, loopback-only
// (src/niveshdristi/webapi). Errors arrive as {error, hint}.

export class ApiError extends Error {
  hint: string;
  status: number;
  error: string;
  constructor(status: number, error: string, hint: string) {
    super(error);
    this.error = error;
    this.hint = hint;
    this.status = status;
  }
}

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const resp = await fetch(`/api/${path}`, { cache: "no-store", signal });
  const body = await resp.json();
  if (!resp.ok) {
    throw new ApiError(resp.status, body.error ?? "unknown error",
                       body.hint ?? "");
  }
  return body as T;
}

export interface FundOverview {
  fund_id: string;
  as_of: string;
  market_labels: { market_id: string; market_name: string;
                   currency_code: string; timezone: string };
  banner: string | null;
  rates_banner: string | null;
  disclaimer: string;
  records: number;
  cash: number;
  positions: Array<{ instrument: { symbol: string; exchange: string;
                                   market_id: string; currency: string },
                     avg_cost: number }>;
  verify: string;
  halted: boolean;
  halt_reason: string | null;
  limitation_codes?: string[];
  kpis: { fund_value: string; net_pnl_session: string;
          gross_pnl_session: string; net_pnl_value: number } | null;
  positions_view: Array<{ symbol: string; quantity: number;
                          avg_cost: number; last_close: number | null;
                          unrealised_pct: number | null }>;
  decisions: Record<string, unknown>;
  change_feed: Array<{ event: string; detail: string }>;
  needs_attention: string[];
  fund_base?: string;
}

export interface NavPoint { session: string; equity: number }
export interface NavSeries { series: NavPoint[] }
export interface GoalFanPoint { month: number; p10: number; p50: number; p90: number; target: number }
export interface GoalFanChart {
  status: string; reason?: string; label?: string; series: GoalFanPoint[];
  assumptions?: Record<string, number | string>; formula?: string; source?: string;
}

export interface PersonalDashboard {
  status: "ok" | "empty" | "not_found";
  portfolios: string[];
  portfolio: {
    name: string | null; source_file: string | null; imported_at: string | null;
    row_count: number; imported_seconds_ago: number | null;
    updated_seconds_ago: number | null; freshness: string;
  };
  user: { display_name: string };
  settings: {
    cash_balance: number | null; benchmark_symbol: string;
    risk_free_rate_annual_pct: number | null; ltcg_holding_days: number;
    ltcg_tax_rate_pct: number | null; short_term_tax_rate_pct: number | null;
    asset_class_targets: Record<string, unknown>;
    asset_class_drift_tolerance_pct: number | null;
    settings_file: string; manual_prices_file: string; analysis_policy_file: string; goals_file: string;
    asset_class_mapping_file: string;
  };
  benchmark_symbol: string;
  source: string;
  fix_command: string;
  kpis: {
    total_value: number | null; holdings_value: number | null;
    total_value_reason: string | null; today_change: number | null;
    cost_return_pct: number | null; cash_balance: number | null;
    projected_annual_income: number | null; average_yield_pct: number | null;
    dividend_status: string;
  };
  health: {
    score: number | null; label: string; formula: string | null;
    volatility_annual_pct: number | null; sharpe: number | null;
    sharpe_status?: string; beta: number | null; drawdown_pct: number | null;
    status: string;
  };
  goals: Array<Record<string, unknown> & { fan_chart?: GoalFanChart }>;
  time_machine: {
    status: string; reason: string | null; series: Array<{
      date: string; value: number; sectors: Record<string, number>;
    }>;
    label?: string; formula?: string; cash_included?: boolean; source?: string; fix_command: string;
  };
  performance: {
    daily: Array<{ date: string; value: number }>;
    benchmark: Array<{ date: string; value: number }>;
    label: string; reason?: string;
    intraday_1d: { series: Array<{ timestamp: string; portfolio: number; benchmark: number }>;
      label: string; reason?: string };
  };
  allocation: {
    classes: Array<{ label: string; actual: number | null; target: number | null;
      drift_pp: number | null; value: number | null }>;
    sectors: Array<{ label: string; actual: number | null; target: number | null; drift_pp: number | null }>;
    target_source: string; drift_tolerance_pp: number | null;
    largest_drift: Record<string, unknown> | null; unmapped: string[]; fix_command: string;
  };
  dividends: {
    annual_estimate: number | null;
    months: Array<{ month: number; estimate: number | null }>;
    daily_history: Array<{ date: string; amount: number }>;
    next_payouts: Array<{ symbol: string; date: string; source: string }>;
    label: string; fix_command: string;
  };
  stress: { scenarios: Array<Record<string, unknown>>; label: string };
  tax: { holdings: Array<Record<string, unknown>>; label: string; as_of: string;
    holding_period_days: number; status: string };
  rebalance: { class_rows: Array<Record<string, unknown>>; status: string;
    estimated_costs: number | null; cost_status: string };
  insights: Array<Record<string, unknown>>;
  analysis: {
    actions: Array<Record<string, unknown>>;
    triggers: Array<Record<string, unknown>>;
    swap_candidates: Array<Record<string, unknown>>;
    correlation_pairs: Array<{ left: string; right: string; correlation: number; alert: boolean }>;
  };
  visuals: {
    treemap: Array<{ symbol: string; sector: string; weight_pct: number; period_change_pct: number | null }>;
    correlation_pairs: Array<{ left: string; right: string; correlation: number; alert: boolean }>;
    radar: { status: string; axes: Array<{ label: string; value: number | null; formula: string; source: string }> };
    source: string;
  };
  holdings: Array<{
    symbol: string; name: string | null; quantity: number | null;
    avg_cost: number | null; price: number | null; value: number | null;
    sparkline: number[];
    gain: number | null; gain_pct: number | null; weight_pct: number | null;
    daily_change: number | null; asset_class: string | null;
    sector: string | null; trailingPE: number | null; priceToBook: number | null;
    momentum_pct: number | null;
    asset_class_reason: string | null; price_source: string;
    freshness: string; manual_price_age_days: number | null;
    as_of: string | null; dividend_12m: number | null; source: string;
    fix_command?: string;
  }>;
}

export function getPersonalDashboard(
  portfolio?: string, signal?: AbortSignal, customShockPct?: number,
): Promise<PersonalDashboard> {
  const params = new URLSearchParams();
  if (portfolio) params.set("portfolio", portfolio);
  if (customShockPct !== undefined) params.set("custom_shock_pct", String(customShockPct));
  const query = params.size ? `?${params}` : "";
  return getJson(`portfolio/dashboard${query}`, signal);
}

export interface WatchRow {
  symbol: string; has_data: boolean;
  last_close: number | null; prev_close: number | null;
  change: number | null; closes: number[];
}
export interface Watchlist { as_of: string | null; rows: WatchRow[] }

export interface HoldingsView {
  as_of: string | null;
  rows: Array<{ symbol: string; quantity: number; avg_cost: number | null;
                last_close: number | null; value: number | null;
                pnl_amount: number | null; pnl_pct: number | null;
                weight_pct: number | null }>;
  total_value: number | null;
}


export interface OrdersView {
  fills: Array<{ symbol: string; side: string; quantity: number | null;
                 price: number | null; session_date: string;
                 fees: number | null; slippage: number | null;
                 commission: number | null }>;
  pending_gated: { log?: Array<Record<string, unknown>>;
                   weights?: Record<string, number> };
}

export interface DeepDive {
  symbol: string;
  resolved_name?: string | null;
  market_labels?: FundOverview["market_labels"];
  banner: string | null; rates_banner: string | null; disclaimer: string;
  candles?: unknown;
  per_model: Array<{ model_id: string; label: string; thesis: string;
                     conviction?: number | null }>;
  zones_evidence_only?: unknown;
  gate_log?: Array<Record<string, unknown>>;
}

export interface QuoteData {
  symbol: string; exchange: string; last: number; change: number;
  change_pct: number; open: number | null; high: number | null;
  low: number | null; prev_close: number | null; volume: number | null;
  exchange_timestamp: string | null; fetched_at: string;
  source: string; freshness_label: string;
}
export interface QuoteResponse {
  quotes: QuoteData[]; exchange: string; market_open: boolean;
}
export function getQuotes(symbols: string[], exchange: string):
    Promise<QuoteResponse> {
  const query = new URLSearchParams({ symbols: symbols.join(","), exchange });
  return getJson(`quotes?${query.toString()}`);
}

export interface LiveQuote {
  symbol: string; status: "pending" | "ok" | "error" | "rate_limited";
  last?: number | null; change?: number | null; change_pct?: number | null;
  open?: number | null; high?: number | null; low?: number | null;
  prev_close?: number | null; volume?: number | null;
  day_range?: { low: number | null; high: number | null };
  fifty_two_week_range?: { low: number | null; high: number | null };
  updated_at: string | null; freshness_label: string; source: string;
  exchange_timestamp?: string | null;
  error?: string;
}
export interface LiveQuotesResponse {
  quotes: LiveQuote[]; market_state: string; market_open: boolean;
  source: string; updated_at: string; freshness_label: string;
  refresh_after_s: number; holiday_note: string | null;
}
export interface HealthStatus {
  explore_dir: string; fund_base: string; user_dir: string; ist_now: string;
  market_state: string; live_snapshot_age_s: number | null;
  live_snapshot_stale: boolean; live_symbol_count: number; stock_data_age_s: number | null;
  feed: { state: string; age_s: number | null; last_error: string | null;
          next_retry_s: number | null; symbol_count: number };
}
export function getHealth(): Promise<HealthStatus> { return getJson("health"); }
export interface IntradayResponse {
  symbol: string; range: string; interval: string;
  bars: Array<{ timestamp: string; open: number | null; high: number | null;
                low: number | null; close: number; volume: number | null }>;
  source: string; fetched_at?: string; age_s?: number; cache_hit?: boolean;
  measured_delay_s?: number; closed_last_session?: boolean; error?: string;
}
export function getIntraday(symbol: string, range: string): Promise<IntradayResponse> {
  return getJson(`intraday?symbol=${encodeURIComponent(symbol)}&range=${encodeURIComponent(range)}`);
}
export function getLiveQuotes(symbols: string[], signal?: AbortSignal):
    Promise<LiveQuotesResponse> {
  return getJson(`live/quotes?symbols=${encodeURIComponent(symbols.join(","))}`,
    signal);
}

export interface NameHit { ticker: string; name: string;
                           exchange: string; source: string }
export function searchNames(q: string, limit = 20, signal?: AbortSignal):
    Promise<{ results: NameHit[] }> {
  return getJson(`names?q=${encodeURIComponent(q)}&limit=${limit}`, signal);
}
export function getNamesStatus():
    Promise<{ stored: boolean; meta?: { merged_total: number;
      retrieved_at: string; sources: Record<string, { rows: number;
        url?: string }> };
      path?: string; hint?: string }> {
  return getJson("names-status");
}
export const EXPLORE_BANNER = "THIRD-PARTY DATA (yfinance), "
  + "UNVERIFIED, DELAYED OR INCOMPLETE POSSIBLE, NOT FUND DATA, "
  + "NOT INVESTMENT ADVICE";

export interface ExploreBar {
  date: string; open: number | null; high: number | null;
  low: number | null; close: number; volume: number;
}
export interface ExploreResult {
  bars: ExploreBar[];
  fundamentals?: Record<string, number | string | null> | null;
  meta: { symbol: string; provider_symbol: string;
          fetched_at: string; rows: number;
          first_date: string; last_date: string };
  banner: string; source: string;
  from_cache: boolean; cache_age_s: number;
  limits: { recent_fetches: number; max_per_hour: number;
            min_interval_s: number;
            seconds_until_next_fetch: number };
}
export interface ExternalFrame {
  columns: string[]; index: string[];
  data: Array<Array<number | string | null>>;
}
export interface ExternalStock {
  available?: boolean; code?: string; symbol?: string; store_name?: string;
  history: { bars: ExploreBar[]; meta: ExploreResult["meta"] | null };
  fundamentals: Record<string, number | string | null> | null;
  details: {
    profile?: Record<string, string | number | null>;
    analyst?: { targetMeanPrice?: number | null;
      recommendations?: ExternalFrame | null };
    ownership?: { heldPercentInsiders?: number | null;
      heldPercentInstitutions?: number | null;
      institutional_holders?: ExternalFrame | null;
      insider_transactions?: ExternalFrame | null };
    financials?: Record<string, ExternalFrame | null>;
    events?: ExternalFrame | null;
    news?: Array<Record<string, unknown>> | null;
    source?: string; fetched_at?: string;
  } | null;
}
export function getExternalStock(symbol: string): Promise<ExternalStock> {
  return getJson(`external-stock?symbol=${encodeURIComponent(symbol)}`);
}
export interface ScreenerRow {
  symbol: string; name: string | null; sector: string | null;
  industry: string | null; price: number | null; volume: number | null;
  change_pct: number | null; market_cap_bucket: string | null;
  trailingPE: number | null; priceToBook: number | null;
  marketCap: number | null; dividendYield: number | null;
  returnOnEquity: number | null; debtToEquity: number | null;
  fifty_two_week_position: number | null;
  return_1m: number | null; return_6m: number | null;
  return_1y: number | null; fetched_at: string | null;
  sparkline?: number[];
}
export interface ScreenerResponse {
  rows: ScreenerRow[]; with_data: number; total: number;
  source: string; fetched_at: string | null;
  bucket_thresholds: { large_min: number | null; mid_min: number | null };
}
export function getScreener(query = new URLSearchParams()): Promise<ScreenerResponse> {
  return getJson(`screener?${query.toString()}`);
}
export interface ExternalMarket {
  top_gainers: ScreenerRow[]; top_losers: ScreenerRow[];
  most_active: ScreenerRow[]; fifty_two_week_highs: ScreenerRow[];
  fifty_two_week_lows: ScreenerRow[];
  sector_performance: Record<string, number>;
  market_mood: {
    value: number | null; status: string; label: string; formula: string; source: string;
    index_symbol: string | null; volatility_index_close: number | null;
    volatility_percentile: number | null; advancers: number | null; decliners: number | null;
    breadth_coverage: number; universe_size: number; fix_command: string;
  };
  with_data: number; total: number; source: string; fetched_at: string | null;
}
export function getExternalMarket(): Promise<ExternalMarket> {
  return getJson("external-market");
}
export function getExternalWatchlist(): Promise<{ symbols: string[] }> {
  return getJson("external-watchlist");
}
export function getExplore(symbol: string, period: string,
                           refresh = false):
    Promise<ExploreResult> {
  return getJson(`explore?symbol=${encodeURIComponent(symbol)}` +
    `&period=${encodeURIComponent(period)}` +
    (refresh ? "&refresh=1" : ""));
}
export function getExploreLimits():
    Promise<{ recent_fetches: number; max_per_hour: number;
              min_interval_s: number;
              seconds_until_next_fetch: number }> {
  return getJson("explore-limits");
}
export function listFunds(): Promise<{ funds: string[] }> {
  return getJson("funds");
}
export function getOverview(fund: string): Promise<FundOverview> {
  return getJson(`overview?fund=${encodeURIComponent(fund)}`);
}
export function getNav(fund: string): Promise<NavSeries> {
  return getJson(`nav?fund=${encodeURIComponent(fund)}`);
}
export function getWatchlist(fund: string): Promise<Watchlist> {
  return getJson(`watchlist?fund=${encodeURIComponent(fund)}`);
}
export function getHoldings(fund: string): Promise<HoldingsView> {
  return getJson(`holdings?fund=${encodeURIComponent(fund)}`);
}
export function getOrders(fund: string): Promise<OrdersView> {
  return getJson(`orders?fund=${encodeURIComponent(fund)}`);
}
export function getDeepDive(fund: string, symbol: string):
    Promise<DeepDive> {
  return getJson(`deepdive?fund=${encodeURIComponent(fund)}` +
                 `&symbol=${encodeURIComponent(symbol)}`);
}
export function getSettings():
    Promise<{ market_labels: { market_name: string; market_id: string;
      currency_code: string; timezone: string; digit_grouping: string } }> {
  return getJson("settings");
}
