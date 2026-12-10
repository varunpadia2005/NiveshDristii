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

export function GoalFanChart({ chart, fixCommand }: {
  chart: Record<string, unknown> | undefined; fixCommand: string;
}) {
  if (!chart || chart.status !== "ok" || !Array.isArray(chart.series) || !chart.series.length) {
    const reason = typeof chart?.reason === "string" ? chart.reason : "Goal assumptions or stored history are missing.";
    return <div className="nd-state">INSUFFICIENT DATA · {reason}<br /><code>{fixCommand}</code></div>;
  }
  const points = chart.series.filter((item): item is Record<string, unknown> =>
    Boolean(item) && typeof item === "object");
  const values = points.flatMap((point) => [point.p10, point.p50, point.p90, point.target])
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  if (!values.length) return <div className="nd-state">INSUFFICIENT DATA · {fixCommand}</div>;
  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = high - low || 1;
  const x = (index: number) => index / Math.max(1, points.length - 1) * 100;
  const y = (value: unknown) => 88 - ((Number(value) - low) / span) * 78;
  const line = (key: string) => points.map((point, index) => `${x(index)},${y(point[key])}`).join(" ");
  const band = [
    ...points.map((point, index) => `${x(index)},${y(point.p90)}`),
    ...points.map((point, index) => `${x(points.length - index - 1)},${y(points[points.length - index - 1].p10)}`),
  ].join(" ");
  const assumptions = chart.assumptions && typeof chart.assumptions === "object"
    ? JSON.stringify(chart.assumptions) : "Assumptions unavailable";
  return <>
    <svg className="nd-feature-chart" viewBox="0 0 100 100" role="img"
      aria-label="Goal simulation p10 to p90 band, median and target">
      <title>{`${String(chart.formula ?? "n/a")}; source: ${String(chart.source ?? "n/a")}; ${assumptions}`}</title>
      <polygon points={band} fill="var(--accent-blue)" opacity=".16" />
      <polyline points={line("target")} fill="none" stroke="var(--caution)" strokeDasharray="2 2" pathLength="1000" className="nd-trace" />
      <polyline points={line("p10")} fill="none" stroke="var(--accent-blue)" pathLength="1000" className="nd-trace" />
      <polyline points={line("p50")} fill="none" stroke="var(--accent)" strokeWidth="1.5" pathLength="1000" className="nd-trace" />
      <polyline points={line("p90")} fill="none" stroke="var(--accent-blue)" pathLength="1000" className="nd-trace" />
    </svg>
    <p className="text-xs text-[var(--text-muted)]">{String(chart.label)} · p10/p50/p90 · target line</p>
    <details className="text-xs"><summary>Formula, assumptions and source</summary>
      <p>{String(chart.formula)} · {String(chart.source)}</p><code>{assumptions}</code>
    </details>
  </>;
}
