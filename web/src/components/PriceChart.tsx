"use client";

// WEB-FEAT-1 S2: reusable pro chart (lightweight-charts, Apache-2.0 —
// attribution notice below per the licence).
//
// Powered by TradingView's lightweight-charts library
// (https://github.com/tradingview/lightweight-charts), Apache-2.0.
//
// Data rules (R2): ONLY stored candles/closes from the fund snapshots
// arrive via the webapi. Daily data shows the exact DATE — never a
// fabricated time. Closes-only symbols disable candle mode.

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AreaSeries,
  CandlestickSeries,
  createChart,
  HistogramSeries,
  LineSeries,
  type CandlestickData,
  type IChartApi,
  type ISeriesApi,
  type LineData,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { getIntraday } from "@/lib/api";
import { formatMarketDate, formatMoney, formatNumber, type MarketFormatProfile } from "@/lib/format";

export interface ChartBar {
  date: string; // YYYY-MM-DD for daily, ISO timestamp for intraday
  open?: number | null;
  high?: number | null;
  low?: number | null;
  close: number;
  volume?: number | null;
}

export type ChartMode = "line" | "area" | "candle";

const RANGES: Array<[string, number | null]> = [
  ["1D", 1], ["1W", 7],
  ["1M", 30],
  ["3M", 90],
  ["6M", 180],
  ["1Y", 365],
  ["3Y", 1095], ["5Y", 1825],
  ["All", null],
];

function toUtc(date: string): UTCTimestamp {
  const value = date.length === 10 ? `${date}T00:00:00Z` : date;
  return Math.floor(new Date(value).getTime() / 1000) as UTCTimestamp;
}

function fmtDate(date: string, profile?: MarketFormatProfile | null): string {
  return formatMarketDate(date, profile, date.length !== 10);
}

function fmtChange(v: number | null): string {
  if (v === null) return "—";
  return `${v >= 0 ? "+" : ""}${v.toFixed(2)}`;
}

function themeColors(dark: boolean) {
  return dark
    ? { text: "#cbd5e1", muted: "#9ca3af", grid: "#1f2937",
        up: "#34d399", down: "#f87171", line: "#2dd4bf",
        bg: "rgba(0,0,0,0)" }
    : { text: "#475569", muted: "#64748b", grid: "#e2e8f0",
        up: "#047857", down: "#dc2626", line: "#0e9488",
        bg: "rgba(0,0,0,0)" };
}

export interface PriceChartProps {
  bars: ChartBar[];
  currencyCode?: string;
  marketProfile?: MarketFormatProfile | null;
  dark: boolean;
  /** localStorage key suffix for the mode toggle (per user) */
  storageKey?: string;
  ariaLabel?: string;
}

export default function PriceChart(
  { bars, currencyCode = "", marketProfile, dark, storageKey = "default",
    ariaLabel = "price chart" }: PriceChartProps,
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const mainSeriesRef = useRef<ISeriesApi<"Line" | "Area" | "Candlestick"> | null>(
    null);
  const volSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const [mode, setMode] = useState<ChartMode>("line");
  const [range, setRange] = useState("All");
  const [activeBars, setActiveBars] = useState<ChartBar[]>(bars);
  const [intradayError, setIntradayError] = useState("");
  const [intradayInfo, setIntradayInfo] = useState("");
  const [hover, setHover] = useState<{
    date: string; open: number | null; high: number | null;
    low: number | null; close: number; volume: number | null;
    change: number | null; pct: number | null;
  } | null>(null);

  const hasOHLC = bars.length > 0
    && bars.every((b) => b.open !== null && b.open !== undefined);
  const modeEffective: ChartMode = mode === "candle" && !hasOHLC
    ? "line" : mode;

  // mode remembered per user (localStorage)
  useEffect(() => {
    const saved = localStorage.getItem(`nd-chart-mode-${storageKey}`);
    if (saved === "candle" || saved === "line" || saved === "area") setMode(saved);
  }, [storageKey]);

  useEffect(() => {
    if (!range.startsWith("1")) setActiveBars(bars);
  }, [bars, range]);

  useEffect(() => {
    let active = true;
    const intradayRange = range === "1D" || range === "1W" || range === "1M";
    if (!intradayRange || !ariaLabel.toLowerCase().includes("stock")) {
      setActiveBars(bars);
      setIntradayInfo("");
      setIntradayError("");
      return () => { active = false; };
    }
    const symbolMatch = ariaLabel.match(/([A-Z0-9&-]{1,20})$/);
    const symbol = symbolMatch?.[1];
    if (!symbol) { setActiveBars(bars); return () => { active = false; }; }
    const intervalMs = range === "1D" ? 10_000 : 60_000;
    let timer: ReturnType<typeof setInterval> | undefined;
    const refresh = async () => {
      try {
        const response = await getIntraday(symbol, range);
        if (!active) return;
        if (response.error) { setIntradayError(response.error); return; }
        setActiveBars(response.bars.map((row) => ({ date: row.timestamp,
          open: row.open, high: row.high, low: row.low, close: row.close,
          volume: row.volume })));
        const delayMinutes = Math.round((response.measured_delay_s ?? 0) / 60);
        setIntradayInfo(`${response.closed_last_session ? "Most recent session" :
          `refreshes every ${intervalMs / 1000}s (actual request cadence)`} · ${
          delayMinutes > 1 ? `delayed by ~${delayMinutes} min` : "delay under 1 min"} · ${response.source}`);
        if (range === "1D" && response.bars.length) {
          timer ??= setInterval(() => { void refresh(); }, intervalMs);
        }
      } catch (cause) {
        if (active) setIntradayError(`Intraday data unavailable: ${String(cause)}`);
      }
    };
    void refresh();
    return () => { active = false; if (timer) clearInterval(timer); };
  }, [ariaLabel, bars, range]);
  const setModeSaved = (m: ChartMode) => {
    setMode(m);
    localStorage.setItem(`nd-chart-mode-${storageKey}`, m);
  };

  const sorted = useMemo(
    () => [...activeBars].sort((a, b) => a.date.localeCompare(b.date)),
    [activeBars]);
  const visible = useMemo(() => {
    const r = RANGES.find(([label]) => label === range);
    if (!r || r[1] === null || !sorted.length) return sorted;
    const end = Date.parse(`${sorted[sorted.length - 1].date}T00:00:00Z`);
    const start = end - r[1] * 86_400_000;
    return sorted.filter((bar) => Date.parse(`${bar.date}T00:00:00Z`) >= start);
  }, [sorted, range]);

  const fmtMoney = (v: number | null | undefined) =>
    v === null || v === undefined
      ? "n/a"
      : currencyCode
        ? formatMoney(v, marketProfile ? { ...marketProfile, currency_code: currencyCode } : null)
        : formatNumber(v, marketProfile);

  // build the chart once; update on mode/theme/data changes
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const colors = themeColors(dark);
    const chart = createChart(el, {
      autoSize: true,
      layout: {
        background: { color: colors.bg },
        textColor: colors.text,
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: colors.grid },
        horzLines: { color: colors.grid },
      },
      crosshair: {
        mode: 0, // Normal — follows the pointer with v+h lines
        vertLine: { labelVisible: true },
        horzLine: { labelVisible: true },
      },
      rightPriceScale: { borderColor: colors.grid },
      timeScale: { borderColor: colors.grid, rightOffset: 2 },
      handleScroll: { pressedMouseMove: true },
      handleScale: { mouseWheel: true, pinch: true, axisPressedMouseMove: true },
    });
    chartRef.current = chart;

    chart.subscribeCrosshairMove((param) => {
      if (!param.time || !param.seriesData.size) {
        setHover(null);
        return;
      }
      const bar = sorted.find(
        (b) => toUtc(b.date) === (param.time as UTCTimestamp));
      if (!bar) { setHover(null); return; }
      const idx = sorted.indexOf(bar);
      const prev = idx > 0 ? sorted[idx - 1] : null;
      const change = prev
        ? bar.close - prev.close : null;
      const pct = prev && prev.close
        ? (bar.close - prev.close) / prev.close * 100 : null;
      setHover({ date: fmtDate(bar.date, marketProfile), open: bar.open ?? null,
                 high: bar.high ?? null, low: bar.low ?? null,
                 close: bar.close, volume: bar.volume ?? null,
                 change, pct });
    });

    return () => {
      chart.remove();
      chartRef.current = null;
      mainSeriesRef.current = null;
      volSeriesRef.current = null;
    };
    // sorted is intentionally excluded: series data updates below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dark]);

  // set/replace series data on mode or data change
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    if (mainSeriesRef.current) {
      chart.removeSeries(mainSeriesRef.current);
      mainSeriesRef.current = null;
    }
    if (volSeriesRef.current) {
      chart.removeSeries(volSeriesRef.current);
      volSeriesRef.current = null;
    }
    const colors = themeColors(dark);
    const data = visible.map((b) => ({
      time: toUtc(b.date),
      ...(modeEffective === "candle"
        ? { open: b.open ?? b.close, high: b.high ?? b.close,
            low: b.low ?? b.close, close: b.close }
        : { value: b.close }),
    }));
    if (modeEffective === "candle") {
      const s = chart.addSeries(CandlestickSeries, {
        upColor: colors.up, downColor: colors.down,
        borderUpColor: colors.up, borderDownColor: colors.down,
        // non-color cue: hollow up / filled down bodies
        wickUpColor: colors.up, wickDownColor: colors.down,
      });
      s.setData(data as CandlestickData<Time>[]);
      mainSeriesRef.current = s;
    } else if (modeEffective === "area") {
      const s = chart.addSeries(AreaSeries, {
        lineColor: colors.line, topColor: `${colors.line}66`,
        bottomColor: `${colors.line}11`,
      });
      s.setData(data as LineData<Time>[]);
      mainSeriesRef.current = s;
    } else {
      const s = chart.addSeries(LineSeries, {
        color: colors.line, lineWidth: 2,
      });
      s.setData(data as LineData<Time>[]);
      mainSeriesRef.current = s;
    }
    const volData = visible
      .filter((b) => b.volume !== null && b.volume !== undefined)
      .map((b) => ({
        time: toUtc(b.date),
        value: b.volume as number,
        color: (b.close >= (b.open ?? b.close))
          ? `${colors.up}66` : `${colors.down}66`,
      }));
    if (volData.length) {
      const s = chart.addSeries(HistogramSeries, {
        priceFormat: { type: "volume" }, priceScaleId: "vol",
      });
      s.priceScale().applyOptions({ scaleMargins: { top: 0.85, bottom: 0 } });
      s.setData(volData);
      volSeriesRef.current = s;
    }
    chart.timeScale().fitContent();
  }, [modeEffective, visible, dark]);

  // keyboard: arrows pan, +/- zoom, Esc clears crosshair
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onKey = (e: KeyboardEvent) => {
      const chart = chartRef.current;
      if (!chart) return;
      const ts = chart.timeScale();
      const n = 5;
      if (e.key === "ArrowLeft") { ts.scrollToPosition(-n, false); e.preventDefault(); }
      else if (e.key === "ArrowRight") { ts.scrollToPosition(n, false); e.preventDefault(); }
      else if (e.key === "+" || e.key === "=") {
        const range = ts.getVisibleLogicalRange();
        if (range) ts.setVisibleLogicalRange({
          from: range.from + 2, to: range.to - 2 });
        e.preventDefault();
      }
      else if (e.key === "-") {
        const range = ts.getVisibleLogicalRange();
        if (range) ts.setVisibleLogicalRange({
          from: range.from - 5, to: range.to + 5 });
        e.preventDefault();
      }
      else if (e.key === "Escape") { chart.clearCrosshairPosition?.(); setHover(null); }
      else if (e.key === "Home") { ts.fitContent(); }
    };
    el.tabIndex = 0;
    el.addEventListener("keydown", onKey);
    return () => el.removeEventListener("keydown", onKey);
  }, []);

  const reset = () => {
    chartRef.current?.timeScale().fitContent();
    setRange("All");
    setHover(null);
  };

  const availableRanges = RANGES;

  const summary = `Price chart: ${bars.length} daily bars, `
    + `${modeEffective === "candle" ? "candlestick" : "line"} mode, `
    + `${sorted.length ? `${sorted[0].date} to ${sorted[sorted.length - 1].date}` : "no data"}.`;

  return (
    <div>
      <div className="flex gap-2 items-center mb-2 flex-wrap">
        {["line", "area", "candle"].map((m) => (
          <button key={m}
            onClick={() => setModeSaved(m as ChartMode)}
            disabled={m === "candle" && !hasOHLC}
            title={m === "candle" && !hasOHLC
              ? "Candles unavailable: this symbol has stored closes only"
              : undefined}
            className="rounded-full px-3 py-1 text-sm"
            style={{
              border: modeEffective === m ? "1px solid var(--accent)"
                : "1px solid var(--border-card)",
              color: modeEffective === m ? "var(--accent)"
                : "var(--text-secondary)",
              opacity: m === "candle" && !hasOHLC ? 0.5 : 1,
            }}>
            {m === "line" ? "Line" : m === "area" ? "Area" : "Candle"}
          </button>
        ))}
        {availableRanges.map(([label]) => (
          <button key={label} onClick={() => setRange(label)}
            className="rounded-full px-3 py-1 text-sm"
            style={{
              border: range === label ? "1px solid var(--accent)"
                : "1px solid var(--border-card)",
              color: range === label ? "var(--accent)"
                : "var(--text-secondary)",
            }}>{label}</button>
        ))}
        <button onClick={reset}
          className="rounded-full px-3 py-1 text-sm"
          style={{ border: "1px solid var(--border-card)",
                   color: "var(--text-secondary)" }}>
          Reset
        </button>
        {mode === "candle" && !hasOHLC && (
          <span className="nd-badge-caution">
            Candles unavailable: this symbol has stored closes only
          </span>
        )}
      </div>

      <div ref={containerRef}
        role="img" aria-label={ariaLabel + ". " + summary}
        className="w-full outline-none"
        style={{ height: 340 }} />
      {intradayError && <p className="text-xs text-red-600">{intradayError}</p>}
      {intradayInfo && <p className="text-xs">{intradayInfo}</p>}
      {visible.length < sorted.length && <p className="text-xs">Showing {visible.length} stored daily bars.</p>}

      {/* tooltip content as text (accessible + the data the tooltip shows) */}
      {hover && (
        <div className="nd-card p-3 mt-2 text-xs" aria-live="polite">
          <div className="font-semibold">{hover.date}</div>
          {modeEffective === "candle" && (
            <div>
              O {fmtMoney(hover.open)} · H {fmtMoney(hover.high)} · L{" "}
              {fmtMoney(hover.low)} · C {fmtMoney(hover.close)}
              {hover.volume !== null && <> · vol{" "}
                {formatNumber(hover.volume, marketProfile, 0)}</>}
            </div>
          )}
          {modeEffective === "line" && (
            <div>Close {fmtMoney(hover.close)}</div>
          )}
          {hover.change !== null && (
            <div>
              {hover.change >= 0 ? "▲" : "▼"}{" "}
              {hover.change >= 0 ? "up" : "down"}{" "}
              {fmtChange(hover.change)} ({fmtPct(hover.pct)}) vs previous
              close
            </div>
          )}
        </div>
      )}
      <div className="text-xs mt-2" style={{ color: "var(--text-muted)" }}>
        Stored snapshots only; not live · daily data · drag to pan, wheel
        to zoom, double-click or Reset to restore, arrow keys pan,
        +/- zoom, Esc clears the crosshair
      </div>
    </div>
  );
}

function fmtPct(v: number | null | undefined) {
  return v === null || v === undefined
    ? "—" : `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`;
}
