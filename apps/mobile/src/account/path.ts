/**
 * Where to go after sign-in. Only paths inside the app: one leading "/", then no second slash,
 * no backslash, no spaces or control characters. Anything else could leave the app.
 */
export function safeNext(next: unknown): string | null {
  const v = Array.isArray(next) ? next[0] : next;
  if (typeof v !== "string" || v.length > 500) return null;
  // eslint-disable-next-line no-control-regex
  if (!/^\/(?!\/)[^\\\u0000-\u0020\u007f]*$/.test(v)) return null;
  const path = v.split(/[?#]/)[0]!;
  if (path.includes("//")) return null;
  // These screens lead to sign-in themselves.
  if (/^\/(sign-in|name|signed-out)(\/|$)/.test(path)) return null;
  return v;
}

export const signInPath = (next?: string | null) => (next ? `/sign-in?next=${encodeURIComponent(next)}` : "/sign-in");

/** A salon code: small letters, digits and dashes. */
export const isSlug = (v: unknown): v is string => typeof v === "string" && /^[a-z0-9][a-z0-9-]{1,40}$/.test(v);

/** Reads a salon code from what people type or paste: "Halden", "https://site/s/halden/book", "closeout://s/halden". */
export function salonCode(input: string): string {
  const v = input.trim().toLowerCase();
  const link = /(?:^|\/)s\/([a-z0-9-]+)/.exec(v);
  if (link) return link[1]!;
  const last = v.replace(/^[a-z]+:\/\//, "").split(/[?#]/)[0]!.split("/").filter(Boolean).pop() ?? "";
  return last.replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");
}

export function slugify(name: string): string {
  return name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30).replace(/-+$/, "");
}

export const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
