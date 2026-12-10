"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, getPersonalDashboard, type PersonalDashboard } from "@/lib/api";

export function usePersonalDashboard(customShockPct?: number) {
  const [data, setData] = useState<PersonalDashboard | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [portfolio, setPortfolio] = useState("");
  const retry = useCallback(() => setReload((value) => value + 1), []);
  useEffect(() => {
    setPortfolio(localStorage.getItem("nd-personal-portfolio") ?? "");
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    getPersonalDashboard(portfolio || undefined, controller.signal, customShockPct).then((result) => {
      setData(result);
      if (!portfolio && result.portfolio.name) {
        setPortfolio(result.portfolio.name);
        localStorage.setItem("nd-personal-portfolio", result.portfolio.name);
      }
      setError("");
    }).catch((cause: unknown) => {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      setData(null);
      setError(cause instanceof ApiError
        ? `${cause.error}${cause.hint ? `. ${cause.hint}` : ""}`
        : cause instanceof Error ? cause.message : String(cause));
    }).finally(() => setLoading(false));
    return () => controller.abort();
  }, [reload, customShockPct, portfolio]);
  return { data, error, loading, retry, portfolio, setPortfolio };
}
