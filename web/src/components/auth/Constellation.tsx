"use client";

import { useEffect, useRef, useState } from "react";
import { MOTION } from "@/lib/motion";

type Particle = { x: number; y: number; vx: number; vy: number };

export function Constellation({ enabled, burst = false }: { enabled: boolean; burst?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [slowDevice, setSlowDevice] = useState(false);

  useEffect(() => {
    setSlowDevice(false);
    if (!enabled) return;
    if (navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency < 4) {
      setSlowDevice(true); return;
    }
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    let frame = 0;
    let last = 0;
    let slowFrames = 0;
    let running = false;
    let burstAt = 0;
    let width = 0;
    let height = 0;
    let particles: Particle[] = [];
    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * ratio);
      canvas.height = Math.floor(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      const count = Math.max(MOTION.canvas.minParticles,
        Math.min(MOTION.canvas.maxParticles, Math.floor((width * height) / MOTION.canvas.particlesPerArea)));
      particles = Array.from({ length: count }, () => ({
        x: Math.random() * width, y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.24, vy: (Math.random() - 0.5) * 0.24,
      }));
    };
    const draw = (time: number) => {
      if (document.visibilityState !== "visible") { running = false; return; }
      if (time - last < MOTION.canvas.targetFrameMs) { frame = requestAnimationFrame(draw); return; }
      if (last && time - last > MOTION.canvas.slowFrameMs) slowFrames += 1;
      last = time;
      if (slowFrames >= MOTION.canvas.slowFrames) { setSlowDevice(true); return; }
      context.clearRect(0, 0, width, height);
      context.globalAlpha = burst ? Math.max(0, 1 - (time - burstAt) / 500) : 1;
      particles.forEach((point, index) => {
        if (burst) {
          point.x += (width / 2 - point.x) * 0.12;
          point.y += (height / 2 - point.y) * 0.12;
        } else {
          point.x = (point.x + point.vx + width) % width;
          point.y = (point.y + point.vy + height) % height;
        }
        context.fillStyle = "rgba(153, 231, 202, .72)";
        context.fillRect(point.x, point.y, 2, 2);
        for (let other = index + 1; other < particles.length; other += 1) {
          const next = particles[other];
          const distance = Math.hypot(point.x - next.x, point.y - next.y);
          if (distance < MOTION.canvas.linkDistance) {
            context.strokeStyle = `rgba(153, 231, 202, ${0.16 * (1 - distance / MOTION.canvas.linkDistance)})`;
            context.beginPath(); context.moveTo(point.x, point.y);
            context.lineTo(next.x, next.y); context.stroke();
          }
        }
      });
      context.globalAlpha = 1;
      // Generated abstract market-like shapes; these contain no market data.
      if (Math.floor(time / 7000) !== Math.floor((time - 32) / 7000)) {
        const x = Math.random() * width * 0.65 + width * 0.15;
        const y = Math.random() * height * 0.5 + height * 0.2;
        context.strokeStyle = "rgba(167, 150, 255, .26)";
        context.beginPath();
        for (let step = 0; step < 5; step += 1) {
          const px = x + step * 11;
          const py = y - Math.sin(step * 0.8) * 17;
          context.moveTo(px, py - 8); context.lineTo(px, py + 8);
          context.moveTo(px - 4, py); context.lineTo(px + 4, py);
        }
        context.stroke();
      }
      if (burst && time - burstAt > 500) { running = false; return; }
      frame = requestAnimationFrame(draw);
    };
    const start = () => {
      if (running || document.visibilityState !== "visible") return;
      running = true;
      burstAt = burst ? performance.now() : 0;
      frame = requestAnimationFrame(draw);
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        cancelAnimationFrame(frame); running = false;
      } else start();
    };
    resize();
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", onVisibility);
    start();
    return () => {
      cancelAnimationFrame(frame); window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [burst, enabled]);

  return <>
    <div className="nd-lock-aurora" aria-hidden="true" />
    {enabled && !slowDevice && <canvas ref={canvasRef} className="nd-constellation" aria-hidden="true" />}
  </>;
}
