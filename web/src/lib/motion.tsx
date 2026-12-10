"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";

export type MotionMode = "full" | "reduced" | "off";

export const MOTION = {
  duration: {
    fast: 120, standard: 220, slow: 480, shimmer: 1500, success: 720,
    flash: 700, ambient: 24000, logo: 1600, tagline: 1400, shake: 320,
  },
  canvas: { targetFrameMs: 33, slowFrameMs: 42, slowFrames: 8,
    particlesPerArea: 24000, minParticles: 18, maxParticles: 48, linkDistance: 100 },
  easing: {
    standard: "cubic-bezier(0.2, 0.75, 0.25, 1)",
    enter: "cubic-bezier(0.16, 1, 0.3, 1)",
  },
  stagger: { step: 40, maxItems: 8 },
} as const;

export function motionDelay(index: number): number {
  return Math.max(0, Math.min(index, MOTION.stagger.maxItems - 1)) * MOTION.stagger.step;
}

type MotionValue = {
  mode: MotionMode;
  canAnimate: boolean;
  visible: boolean;
  setMode: (mode: MotionMode) => void;
};

const MotionContext = createContext<MotionValue>({
  mode: "reduced", canAnimate: false, visible: true, setMode: () => {},
});

function initialMode(): MotionMode {
  if (typeof window === "undefined") return "reduced";
  const saved = localStorage.getItem("nd-motion");
  if (saved === "full" || saved === "reduced" || saved === "off") return saved;
  return matchMedia("(prefers-reduced-motion: reduce)").matches ? "reduced" : "full";
}

export function MotionProvider({ children }: { children: React.ReactNode }) {
  const [mode, setModeState] = useState<MotionMode>("reduced");
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    setModeState(initialMode());
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const updatePreference = (event: MediaQueryListEvent) => {
      if (!localStorage.getItem("nd-motion")) {
        setModeState(event.matches ? "reduced" : "full");
      }
    };
    const updateVisibility = () => setVisible(document.visibilityState === "visible");
    media.addEventListener("change", updatePreference);
    document.addEventListener("visibilitychange", updateVisibility);
    updateVisibility();
    return () => {
      media.removeEventListener("change", updatePreference);
      document.removeEventListener("visibilitychange", updateVisibility);
    };
  }, []);
  useEffect(() => {
    document.documentElement.dataset.motion = mode;
    document.documentElement.dataset.motionVisible = String(visible);
    const root = document.documentElement.style;
    const scale = mode === "full" ? 1 : 0.001;
    root.setProperty("--motion-fast", `${Math.max(1, MOTION.duration.fast * scale)}ms`);
    root.setProperty("--motion-standard", `${Math.max(1, MOTION.duration.standard * scale)}ms`);
    root.setProperty("--motion-slow", `${Math.max(1, MOTION.duration.slow * scale)}ms`);
    root.setProperty("--motion-shimmer", `${Math.max(1, MOTION.duration.shimmer * scale)}ms`);
    root.setProperty("--motion-ease", MOTION.easing.standard);
    root.setProperty("--motion-ease-enter", MOTION.easing.enter);
    root.setProperty("--motion-success", `${Math.max(1, MOTION.duration.success * scale)}ms`);
    root.setProperty("--motion-stagger-step", `${MOTION.stagger.step}ms`);
    root.setProperty("--motion-stagger-limit", String(MOTION.stagger.maxItems));
    for (let index = 0; index < MOTION.stagger.maxItems; index += 1) {
      root.setProperty(`--motion-delay-${index + 1}`, `${motionDelay(index)}ms`);
    }
    root.setProperty("--motion-flash", `${MOTION.duration.flash}ms`);
    root.setProperty("--motion-ambient", `${MOTION.duration.ambient}ms`);
    root.setProperty("--motion-logo", `${MOTION.duration.logo}ms`);
    root.setProperty("--motion-tagline", `${MOTION.duration.tagline}ms`);
    root.setProperty("--motion-shake", `${MOTION.duration.shake}ms`);
  }, [mode, visible]);
  const value = useMemo<MotionValue>(() => ({
    mode,
    canAnimate: mode === "full" && visible,
    visible,
    setMode: (next) => {
      localStorage.setItem("nd-motion", next);
      setModeState(next);
    },
  }), [mode, visible]);
  return <MotionContext.Provider value={value}>{children}</MotionContext.Provider>;
}

export function useMotion(): MotionValue {
  return useContext(MotionContext);
}
