/** Reads comma, semicolon or tab separated text, with quoted cells. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const first = src.split(/\r?\n/, 1)[0] ?? "";
  const sep = [",", ";", "\t"].map((s) => [s, first.split(s).length] as const).sort((a, b) => b[1] - a[1])[0]![0];
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  const endRow = () => { row.push(cell.trim()); if (row.some(Boolean)) rows.push(row); row = []; cell = ""; };
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (c === '"' && !cell.trim()) { quoted = true; cell = ""; }
    else if (c === sep) { row.push(cell.trim()); cell = ""; }
    else if (c === "\n") endRow();
    else if (c !== "\r") cell += c;
  }
  endRow();
  return rows;
}

const NAME = /^(full |customer |client )?name$/i;
const PHONE = /phone|mobile|tel|number|cell/i;
const digits = (s: string) => s.replace(/\D/g, "").length;

/** Finds the name and phone columns, from the heading row or from what the cells look like. */
export function peopleFrom(text: string): { name: string; phone: string }[] {
  const rows = parseCsv(text);
  const head = rows[0];
  if (!head) return [];
  let name = -1, last = -1, phone = -1;
  if (head.every((c) => digits(c) < 5)) {
    phone = head.findIndex((h) => PHONE.test(h));
    name = head.findIndex((h) => NAME.test(h));
    if (name < 0) {
      name = head.findIndex((h) => /first/i.test(h));
      if (name >= 0) last = head.findIndex((h) => /last|surname|family/i.test(h));
    }
  }
  const body = phone >= 0 || name >= 0 ? rows.slice(1) : rows;
  const sample = body[0] ?? [];
  if (phone < 0) phone = sample.findIndex((c) => digits(c) >= 7);
  if (name < 0) name = sample.findIndex((c, i) => i !== phone && !!c);
  return body.map((r) => ({
    name: [r[name] ?? "", last >= 0 ? (r[last] ?? "") : ""].filter(Boolean).join(" "),
    phone: phone >= 0 ? (r[phone] ?? "").replace(/[\s().-]/g, "") : "",
  }));
}
