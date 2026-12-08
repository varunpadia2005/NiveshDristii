"use client";

import { useEffect, useRef, useState } from "react";
import { getLiveQuotes, type LiveQuotesResponse } from "@/lib/api";

export function useLiveQuotes(symbols: string[]) {
  const key = symbols.join(",");
  const [data, setData] = useState<LiveQuotesResponse | null>(null);
  const [error, setError] = useState("");
  const [age, setAge] = useState(0);
  const [flashed, setFlashed] = useState<Record<string, "up" | "down">>({});
  const active = useRef<AbortController | null>(null);
  const previous = useRef<Record<string, number>>({});
  const nextAt = useRef(0);

  useEffect(() => {
    const requested = key.split(",").filter(Boolean);
    nextAt.current = 0;
    previous.current = {};
    if (!requested.length) {
      setData(null);
      setError("");
      return;
    }
    const poll = async () => {
      if (document.visibilityState !== "visible" || active.current ||
          Date.now() < nextAt.current) return;
      const controller = new AbortController();
      active.current = controller;
      try {
        const batches = [];
        for (let start = 0; start < requested.length; start += 25)
          batches.push(requested.slice(start, start + 25));
        const responses = await Promise.all(batches.map((batch) =>
          getLiveQuotes(batch, controller.signal)));
        const response = {
          ...responses[0],
          quotes: responses.flatMap((part) => part.quotes),
          refresh_after_s: Math.max(...responses.map((part) => part.refresh_after_s)),
        };
        if (controller.signal.aborted) return;
        const changes: Record<string, "up" | "down"> = {};
        for (const row of response.quotes) {
          if (row.last === null || row.last === undefined) continue;
          const before = previous.current[row.symbol];
          if (before !== undefined && before !== row.last)
            changes[row.symbol] = row.last > before ? "up" : "down";
          previous.current[row.symbol] = row.last;
        }
        setFlashed(changes);
        setData(response);
        setError("");
        nextAt.current = Date.now() + response.refresh_after_s * 1000;
      } catch (cause) {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : String(cause));
          nextAt.current = Date.now() + 5000;
        }
      } finally {
        if (active.current === controller) active.current = null;
      }
    };
    void poll();
    const interval = setInterval(() => { void poll(); }, 5000);
    const visible = () => { if (document.visibilityState === "visible") void poll(); };
    document.addEventListener("visibilitychange", visible);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", visible);
      active.current?.abort();
      active.current = null;
    };
  }, [key]);

  useEffect(() => {
    const timer = setInterval(() => {
      const row = data?.quotes.find((item) => item.updated_at);
      const updated = row?.exchange_timestamp ?? row?.updated_at;
      setAge(updated ? Math.max(0, Math.floor((Date.now() - Date.parse(updated)) / 1000)) : 0);
    }, 1000);
    return () => clearInterval(timer);
  }, [data]);

  return { data, error, age, flashed };
}
