"use client";

import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { LockScreen } from "./LockScreen";

type AuthStatus = { configured: boolean; authenticated: boolean; retryAfter: number };
const IDLE_TIMEOUT_MS = 15 * 60 * 1000;
const AuthConfiguredContext = createContext(false);

export function useAuthConfigured() {
  return useContext(AuthConfiguredContext);
}

export function AuthGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [status, setStatus] = useState<AuthStatus | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const lastActivity = useRef(Date.now());
  const publicPage = pathname === "/login" || pathname === "/set-passcode";
  const load = useCallback(async (activity = false) => {
    try {
      const response = await fetch("/auth/status", {
        cache: "no-store", headers: activity ? { "X-ND-Activity": "1" } : undefined,
      });
      if (response.ok) setStatus(await response.json() as AuthStatus);
    } catch { /* The local web server may still be starting. */ }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const changed = () => { void load(); };
    const lock = () => {
      void fetch("/auth/lock", { method: "POST" }).finally(() => {
        setStatus((current) => current ? { ...current, authenticated: false } : current);
      });
    };
    window.addEventListener("nd-auth-changed", changed);
    window.addEventListener("nd-lock", lock);
    return () => {
      window.removeEventListener("nd-auth-changed", changed);
      window.removeEventListener("nd-lock", lock);
    };
  }, [load]);
  useEffect(() => {
    if (!status?.configured || !status.authenticated || publicPage) return;
    let lastPing = 0;
    const active = () => {
      lastActivity.current = Date.now();
      if (Date.now() - lastPing > 60_000) { lastPing = Date.now(); void load(true); }
    };
    const events: Array<keyof WindowEventMap> = ["pointerdown", "keydown", "scroll"];
    events.forEach((event) => window.addEventListener(event, active, { passive: true }));
    const timer = window.setInterval(() => {
      if (Date.now() - lastActivity.current >= IDLE_TIMEOUT_MS) window.dispatchEvent(new Event("nd-lock"));
    }, 5000);
    return () => {
      events.forEach((event) => window.removeEventListener(event, active));
      window.clearInterval(timer);
    };
  }, [load, publicPage, status?.authenticated, status?.configured]);

  if (publicPage) return <AuthConfiguredContext.Provider value={Boolean(status?.configured)}>
    {children}
  </AuthConfiguredContext.Provider>;
  const currentPath = typeof window === "undefined" ? pathname : `${pathname}${window.location.search}`;
  if (status?.configured && !status.authenticated) {
    return <AuthConfiguredContext.Provider value>
      {children}<LockScreen kind="login" overlay returnTo={currentPath} />
    </AuthConfiguredContext.Provider>;
  }
  return <AuthConfiguredContext.Provider value={Boolean(status?.configured)}>
    {children}{status && !status.configured && !dismissed && <aside className="nd-passcode-prompt" role="status">
    <span><strong>Set a local passcode?</strong> This convenience lock protects this device, not an account.</span>
    <a href={`/set-passcode?returnTo=${encodeURIComponent(currentPath)}`}>Set passcode</a>
    <button type="button" aria-label="Dismiss passcode reminder" onClick={() => setDismissed(true)}>×</button>
  </aside>}
  </AuthConfiguredContext.Provider>;
}
