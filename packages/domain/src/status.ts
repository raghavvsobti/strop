export const APPOINTMENT_STATUSES = [
  "held",
  "requested",
  "booked",
  "checked_in",
  "in_chair",
  "completed",
  "cancelled",
  "no_show",
  "expired",
  "declined",
] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

/** Statuses that keep the barber's time blocked. Mirrors the database exclusion constraint. */
export const ACTIVE_STATUSES: readonly AppointmentStatus[] = ["held", "requested", "booked", "checked_in", "in_chair"];

export type ChairAction = "confirm" | "accept" | "decline" | "check_in" | "start" | "complete" | "no_show" | "cancel";

const TRANSITIONS: Record<ChairAction, { from: readonly AppointmentStatus[]; to: AppointmentStatus }> = {
  confirm: { from: ["held"], to: "booked" },
  accept: { from: ["requested"], to: "booked" },
  decline: { from: ["requested"], to: "declined" },
  check_in: { from: ["booked"], to: "checked_in" },
  start: { from: ["booked", "checked_in"], to: "in_chair" },
  complete: { from: ["in_chair"], to: "completed" },
  // From checked_in too: somebody who arrived and then walked out must not block closing the day.
  no_show: { from: ["booked", "checked_in"], to: "no_show" },
  cancel: { from: ["held", "requested", "booked", "checked_in"], to: "cancelled" },
};

export class TransitionError extends Error {
  constructor(
    public from: AppointmentStatus,
    public action: ChairAction,
  ) {
    super(`Cannot ${action.replace("_", " ")} a booking that is ${from.replace("_", " ")}`);
  }
}

export function nextStatus(from: AppointmentStatus, action: ChairAction): AppointmentStatus {
  const t = TRANSITIONS[action];
  if (!t.from.includes(from)) throw new TransitionError(from, action);
  return t.to;
}
