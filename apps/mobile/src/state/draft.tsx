import { useLocalSearchParams } from "expo-router";
import { createContext, type ReactNode, useContext, useMemo, useState } from "react";
import { Platform } from "react-native";
import { tokens } from "../api/client";

export interface Address {
  line1: string;
  city?: string;
  lat: number;
  lng: number;
  /** For the door: buzzer, floor. The barber sees it after he accepts. */
  notes?: string;
}

export interface GroupPerson {
  name: string;
  serviceIds: string[];
  staff: string;
}

export interface Draft {
  place: "salon" | "home";
  serviceIds: string[];
  staff: string;
  date: string | null;
  address: Address | null;
  /** The chosen start, kept so it can be held right after signing in. */
  start: string | null;
  group: { people: GroupPerson[]; together: boolean } | null;
}

const empty: Draft = { place: "salon", serviceIds: [], staff: "any", date: null, address: null, start: null, group: null };

// Signing in happens outside the salon's own stack, so the draft lives here, one per salon.
// On the web it also survives a reload of the tab. It is never written to disk on a phone.
const drafts = new Map<string, Draft>();
const store = () => (Platform.OS === "web" ? globalThis.sessionStorage : undefined);
const key = (slug: string) => `strop.draft.${slug}`;
function read(slug: string): Draft {
  const kept = drafts.get(slug);
  if (kept) return kept;
  try {
    const raw = store()?.getItem(key(slug));
    if (raw) return { ...empty, ...(JSON.parse(raw) as Partial<Draft>) };
  } catch {
    /* start fresh */
  }
  return empty;
}
function write(slug: string, d: Draft) {
  drafts.set(slug, d);
  try {
    store()?.setItem(key(slug), JSON.stringify(d));
  } catch {
    /* private mode: memory only */
  }
}
// An address or a family's names must not wait for the next person on this phone.
let was = false;
tokens.subscribe(() => {
  const now = tokens.signedIn();
  if (was && !now) {
    drafts.clear();
    try {
      const s = store();
      for (const k of Object.keys(s ?? {})) if (k.startsWith("strop.draft.")) s?.removeItem(k);
    } catch {
      /* nothing to remove */
    }
  }
  was = now;
});

const Ctx = createContext<{ draft: Draft; update: (p: Partial<Draft>) => void; reset: () => void } | null>(null);

/** The booking in progress, shared by the pick, time and confirm screens. */
export function DraftProvider({ children }: { children: ReactNode }) {
  const { slug = "" } = useLocalSearchParams<{ slug: string }>();
  const [state, setState] = useState(() => ({ slug, draft: read(slug) }));
  const draft = state.slug === slug ? state.draft : read(slug);
  const value = useMemo(() => {
    // Read the latest copy, not the rendered one: two updates in one tap must both count.
    const put = (d: Draft) => {
      write(slug, d);
      setState({ slug, draft: d });
    };
    was = was || tokens.signedIn();
    return { draft, update: (p: Partial<Draft>) => put({ ...read(slug), ...p }), reset: () => put(empty) };
  }, [draft, slug]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useDraft() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useDraft outside DraftProvider");
  return v;
}
