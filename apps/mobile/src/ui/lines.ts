/** Geometry for the line field: fine parallel lines that part around a point, like combed hair. */
export interface Parting {
  /** Position as a fraction of width and height. */
  x: number;
  y: number;
}

/**
 * Vertical offset of a line at horizontal position `x`.
 * Lines above the parting bend up, lines below bend down, falling off with distance.
 * Runs on the UI thread on native, so it is marked as a worklet.
 */
export function lineOffset(x: number, y0: number, w: number, h: number, p: Parting, strength: number, phase: number): number {
  "worklet";
  const px = p.x * w;
  const py = p.y * h;
  const dx = (x - px) / (w * 0.16);
  const dy = y0 - py;
  const side = dy >= 0 ? 1 : -1;
  const near = Math.exp(-Math.abs(dy) / (h * 0.22));
  const push = strength * h * 0.16 * Math.exp(-dx * dx) * near * side;
  const comb = Math.sin(x / w * Math.PI * 2 + y0 / h * 3 + phase) * h * 0.012;
  return push + comb;
}

export function lineCount(h: number): number {
  "worklet";
  return Math.max(12, Math.min(64, Math.round(h / 7)));
}
