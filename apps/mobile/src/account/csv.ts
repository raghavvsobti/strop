import { digitsOf, toE164 } from "./places";

export interface GoodRow { line: number; name: string; phone: string }
export interface BadRow { line: number; name: string; phone: string; reason: string }
export interface ImportReview { good: GoodRow[]; bad: BadRow[]; doubles: number; columns: { name: string; phone: string } | null }

/** Cells of a CSV text. Understands quotes, line breaks inside quotes, and "," ";" or tab between cells. */
export function parseCsv(text: string): { line: number; cells: string[] }[] {
  const src = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const head = src.split("\n").find((l) => l.trim()) ?? "";
  const count = (c: string) => head.replace(/"[^"]*"/g, "").split(c).length - 1;
  const sep = (["\t", ";", ","] as const).reduce((a, b) => (count(b) > count(a) ? b : a), "," as string);
  const rows: { line: number; cells: string[] }[] = [];
  let cells: string[] = [], cell = "", quoted = false, line = 1, start = 1;
  const endRow = () => {
    cells.push(cell.trim());
    if (cells.some(Boolean)) rows.push({ line: start, cells });
    cells = []; cell = "";
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else { if (c === "\n") line++; cell += c; }
    } else if (c === '"' && !cell.trim()) { quoted = true; cell = ""; }
    else if (c === sep) { cells.push(cell.trim()); cell = ""; }
    else if (c === "\n") { endRow(); line++; start = line; }
    else cell += c;
  }
  endRow();
  return rows;
}

const HEAD = {
  phone: /phone|mobile|cell|tel|whatsapp|number|هاتف|جوال|موبايل|رقم/i,
  first: /^(first|given)/i,
  last: /^(last|family|sur)/i,
  name: /name|client|customer|الاسم|اسم|عميل/i,
};
const looksPhone = (v: string) => /^[+\d٠-٩۰-۹\s().\-/]+$/.test(v) && digitsOf(v).length >= 6;

export function reviewRow(line: number, name: string, phone: string, dial: string): GoodRow | BadRow {
  const n = name.replace(/\s+/g, " ").trim();
  const bad = (reason: string): BadRow => ({ line, name: n, phone: phone.trim(), reason });
  if (!phone.trim()) return bad("No phone number");
  if (/e\+?\d+$/i.test(phone.trim())) return bad("The spreadsheet shortened this number");
  const e = /[a-z]/i.test(phone) ? null : toE164(phone, dial);
  if (!e) return bad("Not a phone number");
  if (!n) return bad("No name");
  return n.length > 80 ? bad("The name is too long") : { line, name: n, phone: e };
}

/** Sort rows of a pasted or picked list into ready, bad and double. */
export function reviewImport(text: string, dial: string): ImportReview {
  const rows = parseCsv(text);
  if (!rows.length) return { good: [], bad: [], doubles: 0, columns: null };
  const first = rows[0]!.cells;
  const hasHead = !first.some(looksPhone) && first.some((c) => HEAD.phone.test(c) || HEAD.name.test(c) || HEAD.first.test(c));
  const body = hasHead ? rows.slice(1) : rows;
  const width = Math.max(...rows.map((r) => r.cells.length));
  const score = (i: number) => body.slice(0, 200).filter((r) => looksPhone(r.cells[i] ?? "")).length;
  const cols = Array.from({ length: width }, (_, i) => i);
  const named = hasHead ? cols.filter((i) => HEAD.phone.test(first[i] ?? "")) : [];
  const phoneCol = (named.length ? named : cols).reduce((a, b) => (score(b) > score(a) ? b : a), (named.length ? named : cols)[0]!);
  let nameCols: number[] = [];
  if (hasHead) {
    const f = cols.find((i) => HEAD.first.test(first[i] ?? "")), l = cols.find((i) => HEAD.last.test(first[i] ?? ""));
    const whole = cols.find((i) => i !== phoneCol && HEAD.name.test(first[i] ?? "") && i !== f && i !== l);
    nameCols = f !== undefined ? [f, ...(l !== undefined ? [l] : [])] : whole !== undefined ? [whole] : l !== undefined ? [l] : [];
  }
  if (!nameCols.length) {
    const c = cols.find((i) => i !== phoneCol && body.slice(0, 50).some((r) => /\p{L}/u.test(r.cells[i] ?? "") && !(r.cells[i] ?? "").includes("@")));
    if (c !== undefined) nameCols = [c];
  }
  const out: ImportReview = { good: [], bad: [], doubles: 0, columns: hasHead ? { name: nameCols.map((i) => first[i]).join(" + "), phone: first[phoneCol] ?? "" } : null };
  const seen = new Set<string>();
  for (const r of body) {
    const v = reviewRow(r.line, nameCols.map((i) => r.cells[i] ?? "").join(" "), r.cells[phoneCol] ?? "", dial);
    if ("reason" in v) out.bad.push(v);
    else if (seen.has(v.phone)) out.doubles++;
    else { seen.add(v.phone); out.good.push(v); }
  }
  return out;
}
