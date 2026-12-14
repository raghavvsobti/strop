import { useEffect, useRef, useState } from "react";
import { type LayoutChangeEvent, View } from "react-native";
import { useTheme } from "../theme/ThemeProvider";
import { lineCount, lineOffset } from "./lines";
import type { LineFieldProps } from "./LineField";

/**
 * Web line field on a 2D canvas. Same geometry as the native Skia version,
 * without loading CanvasKit, which keeps the web bundle small.
 */
export function LineField({ height, parting = { x: 0.5, y: 0.5 }, part = 1, drift = false, accentLine = true }: LineFieldProps) {
  const t = useTheme();
  const ref = useRef<HTMLCanvasElement | null>(null);
  const [width, setWidth] = useState(0);
  const state = useRef({ value: 0, velocity: 0, phase: 0 });

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || width === 0) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const reduced = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    if (reduced) state.current.value = part;

    const draw = () => {
      const s = state.current;
      ctx.clearRect(0, 0, width, height);
      const n = lineCount(height);
      const steps = 64;
      for (let i = 0; i < n; i++) {
        const y0 = ((i + 0.5) * height) / n;
        const isAccent = accentLine && i === Math.floor(n * 0.42);
        ctx.beginPath();
        for (let k = 0; k <= steps; k++) {
          const x = (k / steps) * width;
          const y = y0 + lineOffset(x, y0, width, height, parting, s.value, s.phase);
          if (k === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = isAccent ? t.accent : t.muted;
        ctx.globalAlpha = isAccent ? 1 : 0.55;
        ctx.lineWidth = isAccent ? 1.25 : 0.75;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    };

    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const s = state.current;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      // Critically damped spring toward the target.
      const k = 120;
      const c = 2 * Math.sqrt(k) * 0.82;
      s.velocity += (k * (part - s.value) - c * s.velocity) * dt;
      s.value += s.velocity * dt;
      if (drift) s.phase = (s.phase + dt * 0.45) % (Math.PI * 2);
      draw();
      const settled = Math.abs(part - s.value) < 0.001 && Math.abs(s.velocity) < 0.001;
      if (!settled || drift) raf = requestAnimationFrame(tick);
    };
    if (reduced) draw();
    else raf = requestAnimationFrame(tick);

    const onVis = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden && !reduced) {
        last = performance.now();
        raf = requestAnimationFrame(tick);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [width, height, part, drift, accentLine, parting.x, parting.y, t.accent, t.muted]);

  return (
    <View style={{ height }} onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)} aria-hidden>
      {width > 0 && <canvas ref={ref} style={{ width, height, display: "block" }} data-testid="line-field" />}
    </View>
  );
}
