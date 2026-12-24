import type { MyAccount } from "@strop/domain";
import { useLocalSearchParams } from "expo-router";
import type { ReactNode } from "react";
import { useSalonMaybe } from "../api/account";
import type { Salon } from "../api/client";
import { ThemeProvider } from "../theme/ThemeProvider";
import { themeFor } from "../theme/tokens";
import { type DeviceMemory, useDevice } from "./device";
import { NeedAccount } from "./parts";
import { isSlug } from "./path";

export interface Place {
  me: MyAccount;
  /** The salon to go back to. */
  slug: string | null;
  salon: Salon | undefined;
  /** What the person does there. null: he is a customer. */
  job: MyAccount["memberships"][number] | null;
  device: DeviceMemory;
}

/** An account screen. It wears the look of the salon the person came from. */
export function AccountPage({ children }: { children: (p: Place) => ReactNode }) {
  const param = useLocalSearchParams<{ slug?: string }>().slug;
  const device = useDevice();
  const jobs = (me: MyAccount) => me.memberships;
  const slug = isSlug(param) ? param : device?.place && device.place !== "personal" ? device.place : device?.salons[0]?.slug ?? null;
  const salon = useSalonMaybe(slug);
  return (
    <ThemeProvider theme={themeFor(salon.data?.theme.base, salon.data?.theme.accent)}>
      <NeedAccount>
        {(me) => device && children({ me, slug, salon: salon.data, device, job: device.place === "personal" ? null : jobs(me).find((m) => m.slug === slug) ?? (slug ? null : jobs(me)[0] ?? null) })}
      </NeedAccount>
    </ThemeProvider>
  );
}
export const withSlug = (path: string, slug: string | null) => (slug ? `${path}?slug=${slug}` : path);
