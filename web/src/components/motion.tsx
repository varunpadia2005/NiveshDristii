"use client";

import { useEffect, useRef, useState } from "react";
import { MOTION, useMotion } from "@/lib/motion";

export function CountUp({ value, format, fallback = "n/a" }: {
  value: number | null; format: (value: number) => string; fallback?: string;
}) {
  const motion = useMotion();
  const [shown, setShown] = useState(value ?? 0);
  useEffect(() => {
    if (value === null || !motion.canAnimate) { setShown(value ?? 0); return; }
    let frame = 0;
    const started = performance.now();
    const step = (now: number) => {
      const progress = Math.min(1, (now - started) / MOTION.duration.standard);
      setShown(value * (1 - (1 - progress) ** 3));
      if (progress < 1 && document.visibilityState === "visible") frame = requestAnimationFrame(step);
    };
    setShown(0);
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [motion.canAnimate, value]);
  if (value === null || !Number.isFinite(value)) return <>{fallback}</>;
  return <><span aria-hidden="true">{format(shown)}</span><span className="sr-only">{format(value)}</span></>;
}

export function GoalMilestoneConfetti({ goals }: { goals: Array<Record<string, unknown>> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const previous = useRef<Map<string, number> | null>(null);
  const fired = useRef(new Set<string>());
  const motion = useMotion();
  useEffect(() => {
    const current = new Map<string, number>();
    const reached: string[] = [];
    goals.forEach((goal, index) => {
      const progress = typeof goal.progress_pct === "number" ? goal.progress_pct : 0;
      const name = String(goal.name ?? index);
      current.set(name, progress);
      const before = previous.current?.get(name);
      if (before !== undefined && motion.canAnimate) {
        for (const milestone of [25, 50, 75, 100]) {
          const key = `${name}-${milestone}`;
          if (before < milestone && progress >= milestone && !fired.current.has(key)) {
            fired.current.add(key); reached.push(key);
          }
        }
      }
    });
    const prior = previous.current;
    previous.current = current;
    if (!prior || !reached.length || !canvas.current || !motion.canAnimate) return;
    const element = canvas.current;
    const context = element.getContext("2d");
    if (!context) return;
    const width = element.width = window.innerWidth;
    const height = element.height = window.innerHeight;
    const particles = Array.from({ length: Math.min(72, reached.length * 24) }, () => ({
      x: width * (0.25 + Math.random() * 0.5), y: height * 0.35,
      vx: (Math.random() - 0.5) * 5, vy: -Math.random() * 4 - 1,
      life: 1, hue: Math.floor(Math.random() * 150 + 100),
    }));
    let frame = 0;
    let last = 0;
    const draw = (time: number) => {
      if (document.visibilityState !== "visible") return;
      if (time - last > 32) {
        last = time; context.clearRect(0, 0, width, height);
        particles.forEach((particle) => {
          particle.x += particle.vx; particle.y += particle.vy; particle.vy += 0.08;
          particle.life -= 0.012;
          context.globalAlpha = Math.max(0, particle.life);
          context.fillStyle = `hsl(${particle.hue} 70% 60%)`;
          context.fillRect(particle.x, particle.y, 5, 8);
        });
      }
      if (particles.some((particle) => particle.life > 0)) frame = requestAnimationFrame(draw);
      else context.clearRect(0, 0, width, height);
    };
    const resume = () => {
      if (document.visibilityState === "visible") frame = requestAnimationFrame(draw);
    };
    document.addEventListener("visibilitychange", resume);
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame); document.removeEventListener("visibilitychange", resume);
    };
  }, [goals, motion.canAnimate]);
  return <canvas ref={canvas} className="nd-confetti" aria-hidden="true" />;
}
