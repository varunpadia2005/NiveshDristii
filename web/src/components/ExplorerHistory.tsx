"use client";

import { useEffect, useState } from "react";
import { ApiError, getExternalStock, type ExternalFrame, type ExternalStock } from "@/lib/api";
import { useFundCtx } from "@/app/providers";
import { formatMoney, formatNumber } from "@/lib/format";
import PriceChart from "@/components/PriceChart";
import { Badge, Card, EmptyState, ErrorState, Skeleton, Stat, Tabs } from "@/components/ui";

const SOURCE = "Yahoo Finance via yfinance, unverified, possibly delayed";
const FIELDS = ["trailingPE", "forwardPE", "priceToBook", "bookValue", "marketCap",
  "dividendYield", "returnOnEquity", "debtToEquity", "trailingEps",
  "fiftyTwoWeekHigh", "fiftyTwoWeekLow"];
const SECTIONS = ["Overview", "Financials", "Ownership", "Peers", "News", "Events"];

function Frame({ title, frame }: { title: string; frame?: ExternalFrame | null }) {
  return <Card title={title} className="mt-4">
    {!frame?.data?.length ? <p className="text-sm text-[var(--text-muted)]">Not available from this source.</p> :
      <div className="nd-table-scroll"><table className="nd-table">
        <thead><tr><th>Metric</th>{frame.columns.map((column) => <th key={column}>{column}</th>)}</tr></thead>
        <tbody>{frame.index.slice(0, 30).map((metric, index) => <tr key={metric}>
          <th scope="row">{metric}</th>{frame.data[index]?.map((value, column) =>
            <td className="is-numeric" key={column}>{value ?? "not available"}</td>)}
        </tr>)}</tbody>
      </table></div>}
  </Card>;
}

export default function ExplorerHistory({ symbol, exchange }:
    { symbol: string; exchange: string }) {
  const { marketProfile } = useFundCtx();
  const [result, setResult] = useState<ExternalStock | null>(null);
  const [error, setError] = useState("");
  const [active, setActive] = useState("Overview");
  const [retry, setRetry] = useState(0);
  const requestSymbol = exchange === "BSE" && !symbol.endsWith(".BO")
    ? `${symbol}.BO` : symbol;
  useEffect(() => {
    let mounted = true;
    setResult(null);
    setError("");
    getExternalStock(requestSymbol).then((value) => {
      if (mounted) setResult(value);
    }).catch((cause: unknown) => {
      if (mounted) setError(cause instanceof ApiError
        ? `${cause.error}${cause.hint ? ` · ${cause.hint}` : ""}`
        : cause instanceof Error ? cause.message : String(cause));
    });
    return () => { mounted = false; };
  }, [requestSymbol, retry]);
  const facts = result?.fundamentals;
  const details = result?.details;
  const fetchedAt = facts?.fetched_at?.toString() ?? details?.fetched_at;
  const bars = result?.history.bars ?? [];
  const fetchCommand = `python -m niveshdristi data store-yahoo --tickers ${requestSymbol} --period 1y`;
  const emptyTitle = `No stored data for ${requestSymbol} yet`;
  const emptyDetail = "Prices and fundamentals appear after a fetch.";
  const last = bars.at(-1)?.close;
  const low = facts?.fiftyTwoWeekLow;
  const high = facts?.fiftyTwoWeekHigh;
  const rangePct = typeof last === "number" && typeof low === "number"
    && typeof high === "number" && high > low
    ? Math.min(100, Math.max(0, (last - low) / (high - low) * 100)) : null;
  const financials = details?.financials;
  return <section className="mt-5" aria-label="External stock data">
    <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
      <div><h2 className="m-0 text-lg font-bold">Company research</h2>
        <p className="m-0 text-xs text-[var(--text-muted)]">{SOURCE} · fetched {fetchedAt ?? "not fetched yet"} · not part of the fund</p>
        <p className="m-0 text-xs text-[var(--text-muted)]">Data status · {result?.store_name ?? "local Explorer store"} · {fetchedAt ?? "not fetched yet"}</p></div>
      <Badge tone="warning">UNVERIFIED</Badge>
    </div>
    <Tabs label="Stock sections" items={SECTIONS.map((value) => ({ value, label: value }))}
      value={active} onChange={setActive} />
    <div id="stock-sections-panel" role="tabpanel" tabIndex={0}
      aria-labelledby={`stock-sections-panel-${active.toLowerCase()}`}>
    {!result && !error && <Card className="mt-4"><Skeleton rows={5} /></Card>}
    {error && <ErrorState message={`Stored company data unavailable: ${error}`}
      onRetry={() => setRetry((value) => value + 1)} />}
    {result?.available === false && <>
      <EmptyState title={emptyTitle} detail={emptyDetail} command={fetchCommand} copyCommand />
      {active === "Overview" && <Card title="Price history" className="mt-4">
        <EmptyState title={emptyTitle} detail={emptyDetail} command={fetchCommand} copyCommand />
      </Card>}
    </>}
    {result && result.available !== false && <>
    {active === "Overview" && <div className="nd-page-grid mt-4">
      <Card title="Price history" className="nd-span-8">
        {bars.length ? <PriceChart bars={bars} currencyCode={marketProfile?.currency_code ?? ""}
          marketProfile={marketProfile}
          dark={typeof document !== "undefined" && document.documentElement.classList.contains("dark")}
          storageKey={`external-${requestSymbol}`} ariaLabel={`Stock chart ${requestSymbol}`} /> :
          <EmptyState title={emptyTitle} detail={emptyDetail}
            command={fetchCommand} copyCommand />}
      </Card>
      <Card title="Key statistics" className="nd-span-4">
        <div className="grid grid-cols-2 gap-4">
          {FIELDS.map((field) => <Stat key={field} label={field}
            value={field === "marketCap" || field === "bookValue"
              ? formatMoney(facts?.[field] as number | null | undefined, marketProfile)
              : formatNumber(facts?.[field] as number | null | undefined, marketProfile)} />)}
          <Stat label="Sector" value={details?.profile?.sector ?? "not available"} />
          <Stat label="Industry" value={details?.profile?.industry ?? "not available"} />
        </div>
      </Card>
      <Card title="52-week range" className="nd-span-12">
        <div className="flex justify-between text-sm"><span>{formatMoney(low as number | null, marketProfile)}</span>
          <span>{formatMoney(high as number | null, marketProfile)}</span></div>
        {rangePct === null ? <p className="mb-0 text-sm text-[var(--text-muted)]">Not available</p> :
          <div className="nd-range-track" role="img" aria-label={`Price at ${rangePct.toFixed(0)} percent of the 52-week range`}>
            <span style={{ left: `${rangePct}%` }} /></div>}
      </Card>
    </div>}
    {active === "Financials" && <div className="mt-3">
      <Frame title="Yearly income" frame={financials?.income_yearly} />
      <Frame title="Quarterly income" frame={financials?.income_quarterly} />
      <Frame title="Yearly balance sheet" frame={financials?.balance_yearly} />
      <Frame title="Quarterly balance sheet" frame={financials?.balance_quarterly} />
      <Frame title="Yearly cash flow" frame={financials?.cashflow_yearly} />
      <Frame title="Quarterly cash flow" frame={financials?.cashflow_quarterly} />
    </div>}
    {active === "Ownership" && <div className="nd-page-grid mt-4">
      <Card title="Ownership summary" className="nd-span-12">
        <div className="grid gap-4 sm:grid-cols-2">
          <Stat label="Insider ownership" value={formatNumber(details?.ownership?.heldPercentInsiders, marketProfile)} />
          <Stat label="Institutional ownership" value={formatNumber(details?.ownership?.heldPercentInstitutions, marketProfile)} />
        </div><p className="mb-0 mt-3 text-sm text-[var(--text-muted)]">Promoter / institutional subgroup split: not available from this source.</p>
      </Card>
      <div className="nd-span-6"><Frame title="Institutional holders" frame={details?.ownership?.institutional_holders as ExternalFrame | null} /></div>
      <div className="nd-span-6"><Frame title="Insider transactions" frame={details?.ownership?.insider_transactions as ExternalFrame | null} /></div>
    </div>}
    {active === "Peers" && <Card className="mt-4">
      <EmptyState title="Peer comparison unavailable" detail="A verified peer universe is not available in the stored data." />
    </Card>}
    {active === "News" && <Card title="News" className="mt-4">
      {!details?.news?.length ? <EmptyState title="No stored news" detail="News is not available from this source." /> :
        details.news.map((item, index) => <p key={index} className="border-b border-[var(--border-card)] py-2 last:border-0">
          {typeof item.title === "string" ? item.title : "not available"}</p>)}
    </Card>}
    {active === "Events" && <Frame title="Dividends and corporate actions" frame={details?.events} />}
    </>}
    </div>
    {result && <p className="mt-3 text-[10px] text-[var(--text-muted)]">{SOURCE} · fetched {fetchedAt ?? "not fetched yet"}. Missing fields remain not available.</p>}
  </section>;
}
