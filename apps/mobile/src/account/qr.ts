/** A small QR code maker: bytes, error correction M, versions 1 to 10 (213 characters). Returns dark modules by row. */
// Per version: error correction words per block, then [blocks, data words] groups. ISO/IEC 18004 table 9, level M.
const SPEC: [number, [number, number][]][] = [
  [10, [[1, 16]]], [16, [[1, 28]]], [26, [[1, 44]]], [18, [[2, 32]]], [24, [[2, 43]]], [16, [[4, 27]]], [18, [[4, 31]]], [22, [[2, 38], [2, 39]]], [22, [[3, 36], [2, 37]]], [26, [[4, 43], [1, 44]]],
];
const ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

const EXP: number[] = [], LOG: number[] = [];
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
const mul = (a: number, b: number) => (a && b ? EXP[(LOG[a]! + LOG[b]!) % 255]! : 0);

function correction(data: number[], n: number): number[] {
  let gen = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array<number>(gen.length + 1).fill(0);
    gen.forEach((g, j) => { next[j]! ^= g; next[j + 1]! ^= mul(g, EXP[i]!); });
    gen = next;
  }
  const rem = [...data, ...new Array<number>(n).fill(0)];
  for (let i = 0; i < data.length; i++) { const f = rem[i]!; if (f) gen.forEach((g, j) => { rem[i + j]! ^= mul(g, f); }); }
  return rem.slice(data.length);
}

const MASKS: ((r: number, c: number) => boolean)[] = [
  (r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (_r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0, (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

function penalty(m: boolean[][]): number {
  const n = m.length;
  let p = 0, dark = 0;
  const lines = [...m, ...m.map((_, c) => m.map((row) => row[c]!))];
  for (const l of lines) {
    let run = 1;
    for (let i = 1; i <= n; i++) {
      if (i < n && l[i] === l[i - 1]) run++;
      else { if (run >= 5) p += run - 2; run = 1; }
    }
    const s = l.map((v) => (v ? "1" : "0")).join("");
    for (let i = 0; i + 11 <= n; i++) { const w = s.slice(i, i + 11); if (w === "10111010000" || w === "00001011101") p += 40; }
  }
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (m[r]![c]) dark++;
    if (r + 1 < n && c + 1 < n && m[r]![c] === m[r]![c + 1] && m[r]![c] === m[r + 1]![c] && m[r]![c] === m[r + 1]![c + 1]) p += 3;
  }
  return p + Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
}

export function qrMatrix(text: string): boolean[][] | null {
  const bytes = [...unescape(encodeURIComponent(text))].map((c) => c.charCodeAt(0));
  const v = SPEC.findIndex(([, g], i) => bytes.length * 8 + 4 + (i >= 9 ? 16 : 8) <= g.reduce((a, [b, w]) => a + b * w, 0) * 8);
  if (v < 0) return null;
  const [ecc, groups] = SPEC[v]!;
  const total = groups.reduce((a, [b, w]) => a + b * w, 0);
  const bits: number[] = [];
  const put = (value: number, len: number) => { for (let i = len - 1; i >= 0; i--) bits.push((value >> i) & 1); };
  put(4, 4); put(bytes.length, v >= 9 ? 16 : 8); bytes.forEach((b) => put(b, 8));
  put(0, Math.min(4, total * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const words: number[] = [];
  for (let i = 0; i < bits.length; i += 8) words.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  for (let i = 0; words.length < total; i++) words.push(i % 2 ? 0x11 : 0xec);

  const blocks: number[][] = [];
  let at = 0;
  for (const [count, len] of groups) for (let i = 0; i < count; i++) { blocks.push(words.slice(at, at + len)); at += len; }
  const checks = blocks.map((b) => correction(b, ecc));
  const stream: number[] = [];
  for (let i = 0; i < Math.max(...blocks.map((b) => b.length)); i++) for (const b of blocks) if (i < b.length) stream.push(b[i]!);
  for (let i = 0; i < ecc; i++) for (const c of checks) stream.push(c[i]!);

  const n = 21 + v * 4;
  const m = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));
  const fixed = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));
  const set = (r: number, c: number, on: boolean) => { if (r >= 0 && c >= 0 && r < n && c < n) { m[r]![c] = on; fixed[r]![c] = true; } };
  for (const [r0, c0] of [[0, 0], [0, n - 7], [n - 7, 0]] as const)
    for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) { const d = Math.max(Math.abs(r - 3), Math.abs(c - 3)); set(r0 + r, c0 + c, d !== 2 && d !== 4); }
  for (let i = 8; i < n - 8; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  const al = ALIGN[v]!;
  for (const r0 of al) for (const c0 of al) {
    if ((r0 === 6 && c0 === 6) || (r0 === 6 && c0 === n - 7) || (r0 === n - 7 && c0 === 6)) continue;
    for (let r = -2; r <= 2; r++) for (let c = -2; c <= 2; c++) set(r0 + r, c0 + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
  }
  if (v >= 6) {
    let rem = v + 1;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >> 11) * 0x1f25);
    const info = ((v + 1) << 12) | rem;
    for (let i = 0; i < 18; i++) { const on = ((info >> i) & 1) === 1, a = n - 11 + (i % 3), b = Math.floor(i / 3); set(a, b, on); set(b, a, on); }
  }
  const format = (to: (r: number, c: number, on: boolean) => void, mask: number) => {
    let rem = mask; // level M is 00
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >> 9) * 0x537);
    const f = ((mask << 10) | rem) ^ 0x5412;
    const bit = (i: number) => ((f >> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) to(i, 8, bit(i));
    to(7, 8, bit(6)); to(8, 8, bit(7)); to(8, 7, bit(8));
    for (let i = 9; i < 15; i++) to(8, 14 - i, bit(i));
    for (let i = 0; i < 8; i++) to(8, n - 1 - i, bit(i));
    for (let i = 8; i < 15; i++) to(n - 15 + i, 8, bit(i));
    to(n - 8, 8, true);
  };
  format(set, 0);
  let k = 0;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) {
      const c = right - j, up = ((right + 1) & 2) === 0, r = up ? n - 1 - i : i;
      if (!fixed[r]![c]) { m[r]![c] = k < stream.length * 8 && ((stream[k >> 3]! >> (7 - (k & 7))) & 1) === 1; k++; }
    }
  }
  let best: boolean[][] | null = null, low = Infinity;
  MASKS.forEach((mask, i) => {
    const t = m.map((row, r) => row.map((on, c) => (fixed[r]![c] ? on : on !== mask(r, c))));
    format((r, c, on) => { t[r]![c] = on; }, i);
    const p = penalty(t);
    if (p < low) { low = p; best = t; }
  });
  return best;
}
