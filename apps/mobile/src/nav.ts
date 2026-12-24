import type { Role } from "@strop/domain";

/** Where a person lands in a salon: the customer app, a barber's chair, or the shop. Wide screens get the web console. */
export function homeFor(slug: string, role: Role | null | undefined, wide: boolean): string {
  if (role === "barber") return `/s/${slug}/chair`;
  if (role === "owner" || role === "admin" || role === "desk") return wide ? `/s/${slug}/admin` : `/s/${slug}/shop`;
  return `/s/${slug}`;
}
export const WIDE = 900;
