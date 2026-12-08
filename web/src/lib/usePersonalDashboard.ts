"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, getPersonalDashboard, type PersonalDashboard } from "@/lib/api";

export function usePersonalDashboard(customShockPct?: number) {
  const [data, setData] = useState<PersonalDashboard | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const retry = useCallback(() => setReload((value) => value + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    getPersonalDashboard(undefined, controller.signal, customShockPct).then((result) => {
      setData(result);
      setError("");
    }).catch((cause: unknown) => {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      setData(null);
      setError(cause instanceof ApiError
        ? `${cause.error}${cause.hint ? `. ${cause.hint}` : ""}`
        : cause instanceof Error ? cause.message : String(cause));
    }).finally(() => setLoading(false));
    return () => controller.abort();
  }, [reload, customShockPct]);
  return { data, error, loading, retry };
}
