import { createContext, type ReactNode, useContext, useMemo, useState } from "react";

export interface Address {
  line1: string;
  city?: string;
  lat: number;
  lng: number;
}

export interface Draft {
  place: "salon" | "home";
  serviceIds: string[];
  staff: string;
  date: string | null;
  address: Address | null;
}

const empty: Draft = { place: "salon", serviceIds: [], staff: "any", date: null, address: null };

const Ctx = createContext<{ draft: Draft; update: (p: Partial<Draft>) => void; reset: () => void } | null>(null);

/** The booking in progress, shared by the pick, time and confirm screens. */
export function DraftProvider({ children }: { children: ReactNode }) {
  const [draft, setDraft] = useState<Draft>(empty);
  const value = useMemo(
    () => ({ draft, update: (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p })), reset: () => setDraft(empty) }),
    [draft],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useDraft() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useDraft outside DraftProvider");
  return v;
}
