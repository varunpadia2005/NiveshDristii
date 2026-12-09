"use client";

import { useEffect, useRef, useState, type FormEvent, type PointerEvent } from "react";
import { useRouter } from "next/navigation";
import { MOTION, useMotion } from "@/lib/motion";
import { Constellation } from "./Constellation";

export function LockScreen({ kind, overlay = false, returnTo = "/" }: {
  kind: "login" | "setup"; overlay?: boolean; returnTo?: string;
}) {
  const router = useRouter();
  const motion = useMotion();
  const card = useRef<HTMLElement>(null);
  const [passcode, setPasscode] = useState("");
  const [confirm, setConfirm] = useState("");
  const [visible, setVisible] = useState(false);
  const [caps, setCaps] = useState(false);
  const [error, setError] = useState("");
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState(false);
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const strength = Math.min(4, Number(passcode.length >= 8) + Number(passcode.length >= 12) +
    Number(/[A-Z]/.test(passcode) && /[a-z]/.test(passcode)) +
    Number(/[0-9]/.test(passcode) && /[^A-Za-z0-9]/.test(passcode)));

  useEffect(() => {
    if (wait <= 0) return;
    const timer = window.setInterval(() => setWait((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [wait > 0]);

  const pointerMove = (event: PointerEvent<HTMLElement>) => {
    if (!motion.canAnimate || event.pointerType !== "mouse" || !card.current) return;
    const rect = card.current.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width - 0.5;
    const y = (event.clientY - rect.top) / rect.height - 0.5;
    card.current.style.setProperty("--tilt-x", `${-y * 4}deg`);
    card.current.style.setProperty("--tilt-y", `${x * 4}deg`);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    if (kind === "setup" && passcode !== confirm) { setError("Passcodes do not match."); return; }
    setBusy(true);
    const params = new URLSearchParams(window.location.search);
    try {
      const response = await fetch(`/auth/${kind === "setup" ? "set-passcode" : "login"}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passcode, confirm, returnTo: params.get("returnTo") ?? returnTo }),
      });
      const body = await response.json();
      if (!response.ok) {
        setError(body.error ?? "Unable to unlock locally.");
        setWait(Number(body.retryAfter) || 0);
        if (kind === "login") card.current?.classList.remove("nd-lock-shake");
        requestAnimationFrame(() => card.current?.classList.add("nd-lock-shake"));
        return;
      }
      setSuccess(true);
      window.dispatchEvent(new Event("nd-auth-changed"));
      window.setTimeout(() => router.replace(body.returnTo || "/"),
        motion.canAnimate ? MOTION.duration.success : MOTION.duration.fast);
    } catch {
      setError("Local app could not be reached. Check that the web server is running.");
    } finally { setBusy(false); }
  };

  const skipSetup = async () => {
    setBusy(true);
    setError("");
    try {
      const params = new URLSearchParams(window.location.search);
      const response = await fetch("/auth/skip-passcode", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ returnTo: params.get("returnTo") ?? returnTo }),
      });
      const body = await response.json();
      if (!response.ok) { setError(body.error ?? "Unable to skip passcode setup."); return; }
      setSuccess(true);
      window.setTimeout(() => router.replace(body.returnTo || "/"),
        motion.canAnimate ? MOTION.duration.success : MOTION.duration.fast);
    } catch {
      setError("Local app could not be reached. Check that the web server is running.");
    } finally { setBusy(false); }
  };

  const rootClass = `nd-lock-page${overlay ? " nd-lock-overlay" : ""}`;
  return <section className={rootClass} data-theme={theme}
    aria-label={kind === "setup" ? "Set local passcode" : "Unlock local app"}>
    <Constellation enabled={motion.canAnimate} burst={success} />
    <button type="button" className="nd-lock-theme" onClick={() => setTheme((value) => value === "dark" ? "light" : "dark")}>
      Use {theme === "dark" ? "light" : "dark"} appearance
    </button>
    <article ref={card} className={`nd-lock-card${success ? " nd-lock-success" : ""}`}
      onPointerMove={pointerMove} onPointerLeave={() => {
        card.current?.style.setProperty("--tilt-x", "0deg");
        card.current?.style.setProperty("--tilt-y", "0deg");
      }}>
      <div className="nd-lock-logo" aria-hidden="true">
        <svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="27" />
          <path d="M14 34c7-12 14-17 20-17s13 5 17 17c-4 12-11 17-17 17s-13-5-20-17Z" />
          <circle className="nd-lock-logo-eye" cx="32" cy="34" r="4" />
        </svg>
      </div>
      <p className="nd-lock-brand">NiveshDristi</p>
      <p className="nd-lock-tagline" lang="hi">निवेश दृष्टि</p>
      <h1>{kind === "setup" ? "Set your passcode" : "Welcome back"}</h1>
      <p className="nd-lock-honesty">Local lock. Protects this app on this device. Not an account.</p>
      <form onSubmit={submit}>
        <label className="nd-lock-field"><span>{kind === "setup" ? "Passcode" : "Passcode"}</span>
          <input autoFocus type={visible ? "text" : "password"} autoComplete={kind === "setup" ? "new-password" : "current-password"}
            minLength={8} maxLength={1024} value={passcode} onChange={(event) => setPasscode(event.target.value)}
            onKeyUp={(event) => setCaps(event.getModifierState("CapsLock"))} required />
          <button type="button" className="nd-lock-show" onClick={() => setVisible((value) => !value)}>
            {visible ? "Hide" : "Show"}
          </button>
        </label>
        {kind === "setup" && <>
          <div className="nd-strength" aria-label={`Local passcode strength ${strength} of 4`}>
            {[1, 2, 3, 4].map((part) => <span key={part} data-filled={part <= strength} />)}
          </div>
          <p className="nd-lock-help">Use at least 8 characters. This local strength meter does not send your passcode.</p>
          <label className="nd-lock-field"><span>Confirm passcode</span>
            <input type={visible ? "text" : "password"} autoComplete="new-password" minLength={8} maxLength={1024}
              value={confirm} onChange={(event) => setConfirm(event.target.value)} required />
          </label>
        </>}
        {caps && <p className="nd-lock-warning" role="status">Caps Lock is on.</p>}
        {error && <p className="nd-lock-error" role="alert">{error}</p>}
        {wait > 0 && <p className="nd-lock-help" role="status">Try again in {wait} seconds.</p>}
        <button className="nd-lock-submit" type="submit" disabled={busy || wait > 0 || success}>
          {busy ? "Checking locally…" : kind === "setup" ? "Set passcode" : "Unlock"}
        </button>
      </form>
      {kind === "setup" && <button type="button" className="nd-button mt-3"
        disabled={busy || success} onClick={() => void skipSetup()}>Skip for now</button>}
      <p className="nd-lock-foot">Stored only on this device. Anyone with file access can reset this convenience lock; it is not encryption.</p>
    </article>
  </section>;
}
