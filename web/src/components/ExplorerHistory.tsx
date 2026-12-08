"use client";

import { useEffect, useState } from "react";
import { getExternalStock, type ExternalFrame, type ExternalStock } from "@/lib/api";
import PriceChart from "@/components/PriceChart";

const SOURCE = "Yahoo Finance via yfinance, unverified, possibly delayed";
const FIELDS = ["trailingPE", "forwardPE", "priceToBook", "bookValue",
  "marketCap", "dividendYield", "returnOnEquity", "debtToEquity",
  "trailingEps", "fiftyTwoWeekHigh", "fiftyTwoWeekLow"];

function Frame({ title, frame, fetchedAt }: {
    title: string; frame?: ExternalFrame | null; fetchedAt?: string }) {
  return <section className="nd-card p-4 mt-3">
    <h3 className="font-semibold">{title}</h3>
    {!frame?.data?.length ? <p>not available from this source</p> :
      <div className="overflow-x-auto"><table className="text-xs">
        <thead><tr><th>Metric</th>{frame.columns.map((column) =>
          <th key={column}>{column}</th>)}</tr></thead>
        <tbody>{frame.index.slice(0, 20).map((metric, i) =>
          <tr key={metric}><th>{metric}</th>{frame.data[i]?.map((value, j) =>
            <td key={j}>{value ?? "not available"}</td>)}</tr>)}</tbody>
      </table></div>}
    <p className="text-[10px]">{SOURCE} · fetched at {fetchedAt ?? "not available"}</p>
  </section>;
}

export default function ExplorerHistory({ symbol, exchange }:
    { symbol: string; exchange: string }) {
  const [result, setResult] = useState<ExternalStock | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (exchange !== "NSE") return;
    let active = true;
    setResult(null);
    getExternalStock(symbol).then((value) => { if (active) setResult(value); })
      .catch(() => { if (active) setError("Stored data not available"); });
    return () => { active = false; };
  }, [symbol, exchange]);
  const facts = result?.fundamentals;
  const details = result?.details;
  const at = facts?.fetched_at?.toString() ?? details?.fetched_at;
  const low = facts?.fiftyTwoWeekLow;
  const high = facts?.fiftyTwoWeekHigh;
  const last = result?.history.bars.at(-1)?.close;
  const pct = typeof low === "number" && typeof high === "number" &&
    typeof last === "number" && high > low
    ? Math.min(100, Math.max(0, (last - low) / (high - low) * 100)) : null;
  return <section className="mt-3">
    <h2 className="font-semibold">External stock data</h2>
    {exchange !== "NSE" && <p>BSE history mapping is not available.</p>}
    {exchange === "NSE" && !result && <p>{error || "Loading stored data…"} — run{" "}
      <code>nd data store-yahoo --tickers {symbol}</code></p>}
    {result && <>
      <p className="text-xs">{SOURCE} · fetched at {at ?? "not available"} · not part of the fund</p>
      {result.history.bars.length ? <PriceChart bars={result.history.bars}
        currencyCode="INR" dark={false} storageKey={`external-${symbol}`}
        ariaLabel={`Stock chart ${symbol}`} /> :
        <p>Price chart not available</p>}
      <section className="nd-card p-4 mt-3">
        <h3 className="font-semibold">Key stats and fundamentals</h3>
        <dl className="grid grid-cols-2 gap-2 text-sm">
          <div><dt>Face value</dt><dd>{details?.profile?.faceValue ?? "not available"}</dd></div>
          <div><dt>Sector</dt><dd>{details?.profile?.sector ?? "not available"}</dd></div>
          <div><dt>Industry</dt><dd>{details?.profile?.industry ?? "not available"}</dd></div>
          {FIELDS.map((field) => <div key={field}><dt>{field}</dt>
            <dd>{facts?.[field] ?? "not available"}</dd></div>)}
          <div><dt>Industry PE</dt><dd>not available — derived peer data pending</dd></div>
          <div><dt>ROCE</dt><dd>not available from stored statements</dd></div>
        </dl>
        {pct !== null && <div className="mt-3 text-xs">
          52-week range: {low} <progress value={pct} max={100} /> {high}
        </div>}
        <p className="text-[10px]">{SOURCE} · fetched at {at ?? "not available"}</p>
      </section>
      <Frame title="Yearly income" frame={details?.financials?.income_yearly} fetchedAt={at} />
      <Frame title="Quarterly income" frame={details?.financials?.income_quarterly} fetchedAt={at} />
      <Frame title="Yearly balance sheet" frame={details?.financials?.balance_yearly} fetchedAt={at} />
      <Frame title="Quarterly balance sheet" frame={details?.financials?.balance_quarterly} fetchedAt={at} />
      <Frame title="Yearly cash flow" frame={details?.financials?.cashflow_yearly} fetchedAt={at} />
      <Frame title="Quarterly cash flow" frame={details?.financials?.cashflow_quarterly} fetchedAt={at} />
      <section className="nd-card p-4 mt-3">
        <h3 className="font-semibold">Ownership</h3>
        <p>Insider: {details?.ownership?.heldPercentInsiders ?? "not available"} ·{" "}
          Institutional: {details?.ownership?.heldPercentInstitutions ?? "not available"}</p>
        <p>Promoter / FII / DII split: not available from this source</p>
        <p className="text-[10px]">{SOURCE} · fetched at {at ?? "not available"}</p>
      </section>
      <Frame title="Institutional holders" frame={details?.ownership?.institutional_holders as ExternalFrame | null} fetchedAt={at} />
      <Frame title="Insider transactions" frame={details?.ownership?.insider_transactions as ExternalFrame | null} fetchedAt={at} />
      <Frame title="Analyst recommendations" frame={details?.analyst?.recommendations as ExternalFrame | null} fetchedAt={at} />
      <section className="nd-card p-4 mt-3"><h3 className="font-semibold">Analyst targets</h3>
        <p>Mean target: {details?.analyst?.targetMeanPrice ?? "not available"}</p>
        <p className="text-[10px]">{SOURCE} · fetched at {at ?? "not available"}</p>
      </section>
      <section className="nd-card p-4 mt-3"><h3 className="font-semibold">News</h3>
        {!details?.news?.length ? <p>not available from this source</p> :
          details.news.map((item, i) => <p key={i}>{typeof item.title === "string" ?
            item.title : "not available"}</p>)}
        <p className="text-[10px]">{SOURCE} · fetched at {at ?? "not available"}</p>
      </section>
      <Frame title="Dividends and splits" frame={details?.events} fetchedAt={at} />
      <section className="nd-card p-4 mt-3"><h3>Peers and F&amp;O</h3>
        <p>not available from this source</p>
        <p className="text-[10px]">{SOURCE} · fetched at {at ?? "not available"}</p>
      </section>
    </>}
  </section>;
}
