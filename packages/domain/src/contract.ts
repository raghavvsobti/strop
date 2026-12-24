/**
 * The Closeout API contract. The server returns these shapes and the app reads them.
 *
 * Paths marked S are under /v1/salons/:slug. Money is always integer minor units.
 * Instants are ISO strings in UTC. Dates are local salon days, "YYYY-MM-DD".
 * Errors are { status, code, title }: `code` is stable, `title` is ready to show.
 *
 * Who may call what (the server decides, the app only hides):
 *   owner     everything
 *   admin     runs the shop, plus each grant the owner switched on
 *   desk      runs the shop: calendar, line, check-in, checkout, customers; plus grants
 *   barber    only his own chair, customers he has served, and his own numbers
 *   customer  only his own visits, line place, waitlist, cuts, packs
 */

export type Role = "owner" | "admin" | "desk" | "barber";

/** What the owner can switch on for an admin or front desk person. */
export const GRANTS = ["reports", "policies", "team", "evaluation", "refunds", "prices", "closing", "outreach", "look"] as const;
export type Grant = (typeof GRANTS)[number];

/** How a salon's app looks. PUT /theme {base, accent?, layout?} (look grant). */
export const THEME_NAMES = ["ledger", "afterhours", "ink", "chalk", "moss", "clay", "signal", "rosewater", "harbor", "receipt"] as const;
export type ThemeName = (typeof THEME_NAMES)[number];
export const LAYOUT_NAMES = ["regular", "chairs", "board", "poster", "menu"] as const;
export type LayoutName = (typeof LAYOUT_NAMES)[number];

// ================================================================== account (routes/account.ts)

export interface NotifyPrefs {
  dayBefore: boolean;
  twoHours: boolean;
  late: boolean;
  rate: boolean;
  /** Offers and "time for a cut" texts. Off until the customer turns it on. */
  news: boolean;
}

/** GET /v1/me (existing `user` and `memberships`, extended). PATCH /v1/me {name?, email?, language?, notify?} -> MyAccount */
export interface MyAccount {
  user: { id: string; name: string; phone: string; email: string | null; language: "en" | "ar"; notify: NotifyPrefs; platformOwner: boolean };
  /** `grants`: every grant for an owner, the switched-on ones for admin and desk, none for a barber. */
  memberships: { slug: string; name: string; kind: "salon" | "solo"; role: Role; grants: Grant[] }[];
}

/** GET /v1/me/sessions -> {sessions}. DELETE /v1/me/sessions/:id. POST /v1/me/sign-out-everywhere.
 *  POST /v1/auth/logout {refreshToken} -> {ok}: works without an access token, never errors on an unknown token.
 *  Sign-in (otp/verify) accepts an optional `device` label, up to 80 characters. */
export interface Session {
  id: string;
  device: string;
  current: boolean;
  signedInAt: string;
  lastSeenAt: string;
}

/** DELETE /v1/me {confirmName} -> {ok, undoUntil}. Upcoming visits are cancelled, sessions end. Signing in within 30 days undoes it.
 *  409 owns_salon when the person is the only owner of a salon. */

/** GET /v1/slugs/:slug -> {slug, free: boolean, suggestion: string|null} */

/** POST /v1/salons (signed in) -> 201 {slug}. Caller becomes the owner; for kind "solo", or when alsoBarber, he gets a chair too.
 *  At most 5 salons per person. */
export interface NewSalon {
  kind: "salon" | "solo";
  name: string;
  slug: string;
  address: string;
  phone?: string;
  timezone: string;
  currency: string;
  alsoBarber: boolean;
  hours: { weekday: number; opens: string; closes: string }[];
  services: { name: string; kind: "main" | "addon"; durationMin: number; priceMinor: number }[];
}

/** S GET /setup (owner/admin) -> SalonSetup. S PATCH /setup {name?,address?,phone?,cashFloatMinor?,tax?} (owner).
 *  S PUT /setup/hours {hours} replaces the week. S POST /closures {from,to,reason} (dates, inclusive). S DELETE /closures/:id */
export interface SalonSetup {
  name: string;
  slug: string;
  address: string;
  phone: string;
  timezone: string;
  currency: string;
  cashFloatMinor: number;
  tax: { label: string; bps: number; number: string };
  hours: { weekday: number; opens: string; closes: string }[];
  closures: { id: string; from: string; to: string; reason: string }[];
  /** For the getting-started list. */
  counts: { services: number; barbers: number; customers: number };
}

/** S GET /my-chair (barber) -> MyChair. S PUT /my-chair/hours {hours} (own shift, must sit inside opening hours).
 *  S PUT /my-chair/home {enabled, radiusKm, calloutFeeMinor, minOrderMinor, travelMin, autoAccept, lat, lng, hours}. */
export interface MyChair {
  staffId: string;
  /** How he is paid. On rent or a wage, the home visit share does not apply. */
  deal: "share" | "rent" | "wage";
  name: string;
  bio: string;
  hours: { weekday: number; from: string; to: string }[];
  timeOff: TimeOff[];
  home: { enabled: boolean; radiusKm: number; calloutFeeMinor: number; minOrderMinor: number; travelMin: number; autoAccept: boolean; lat: number; lng: number; hours: { weekday: number; opens: string; closes: string }[] } | null;
}
/** S GET /time-off -> {items} (barber: own; manager: all). S POST /time-off {from,to,kind,reason?,staffId?}: dates or instants.
 *  A barber's request is "requested", a manager's is approved at once.
 *  So is a barber's own break of up to 60 minutes in empty time, 90 minutes a day at most. S POST /time-off/:id/approve | /reject (team grant). S DELETE /time-off/:id */
export interface TimeOff {
  id: string;
  staffId: string;
  staffName: string;
  from: string;
  to: string;
  allDay: boolean;
  kind: "break" | "leave" | "other";
  status: "requested" | "approved" | "rejected";
  /** Visits already booked in that time. */
  bookings: number;
  /** His own words. Only he and the managers see them. */
  reason: string;
}

/** S GET /access (owner) -> AccessList. S POST /access {name, phone, role: "admin"|"desk", grants: Grant[]} -> 201 AccessList.
 *  S PATCH /access/:membershipId {role?, grants?}. S DELETE /access/:membershipId. The last owner cannot be changed. */
export interface AccessList {
  people: { membershipId: string; name: string; phone: string; role: Role; grants: Grant[]; you: boolean }[];
  grants: { key: Grant; label: string }[];
}

/** S GET /customers?q=&limit= -> {customers: CustomerRow[]} (shop side; a barber sees customers he has served).
 *  S POST /customers/import {rows: {name, phone}[]} (owner/admin, up to 2000) -> {added, doubles, invalid: {row, reason}[]} */
export interface CustomerRow {
  id: string;
  name: string;
  phone: string | null;
  visits: number;
  lastVisit: string | null;
}

/** GET /v1/platform/salons (platform owner only) -> {salons}. POST /v1/platform/salons/:slug/status {status} */
export interface PlatformSalon {
  slug: string;
  name: string;
  kind: "salon" | "solo";
  status: "active" | "suspended";
  chairs: number;
  createdAt: string;
  /** Last day closed. Never an amount. */
  lastClosed: string | null;
  lastClosedAt: string | null;
}

// ================================================================== people (routes/people.ts)

/** S GET /me/usual -> {usual: Usual | null}. The last completed salon visit, and when it can happen again. */
export interface Usual {
  serviceIds: string[];
  label: string;
  staffId: string;
  staffName: string;
  priceMinor: number;
  durationMin: number;
  lastVisit: string;
  /** Up to 4 open starts in the next 14 days, on different days where possible. First is the best match for the usual weekday and hour. */
  next: string[];
}

/** S GET /line -> LineStatus (public; `mine` when signed in). Wait is an estimate from open chairs, bookings and people ahead. */
export interface LineStatus {
  /** False when closed, when the shop shut the line, or when nobody is free again today. */
  open: boolean;
  closedReason: string | null;
  ahead: number;
  waitMin: number | null;
  byStaff: { staffId: string; name: string; ahead: number; waitMin: number }[];
  mine: LinePlace | null;
}
/** S POST /line {serviceIds, staff: "any"|id} -> 201 LinePlace. S POST /line/:id/arrive | /leave | /let-one-go -> LinePlace.
 *  A customer has one live place per salon (409 already_in_line). When one person is left ahead he gets a text once. */
export interface LinePlace {
  id: string;
  name: string;
  /** 1 = next. */
  position: number;
  ahead: number;
  waitMin: number;
  expectedAt: string;
  status: "waiting" | "arrived" | "seated" | "left" | "skipped";
  staff: { id: string; name: string } | null;
  serviceIds: string[];
  services: string;
  priceMinor: number;
  joinedAt: string;
  appointmentId: string | null;
}
/** S GET /line/shop (shop side or barber) -> LineShop. S POST /line/shop {name, phone?, serviceIds, staff} -> 201 LineShop.
 *  S POST /line/:id/seat {staffId} -> Appointment (becomes a checked-in walk-in). S POST /line/:id/skip. S POST /line/:id/assign {staffId|null}.
 *  S PUT /line/shop {open}. A barber may seat only at his own chair. */
export interface LineShop {
  open: boolean;
  people: (LinePlace & { phone: string | null; waitedMin: number })[];
}
/** S GET /screen (public, for the wall and the door tablet) -> ShopScreen. First name and initial only. */
export interface ShopScreen {
  name: string;
  slug: string;
  timezone: string;
  now: string;
  line: { open: boolean; ahead: number; waitMin: number | null };
  chairs: { staffId: string; name: string; state: "free" | "busy" | "off"; with: string | null; endsAt: string | null; next: { at: string; name: string } | null; then: { at: string; name: string } | null }[];
}
/** S POST /screen/check-in {phone, } -> {name, staffName, at}: the door tablet checks in today's booking by phone number.
 *  Same answer for "no booking" and "unknown number" (404 no_booking). Tight rate limit. */

/** S POST /waitlist {date, serviceIds, staff: "any"|id, anyStaff, windows} -> 201 WaitlistItem. S GET /me/waitlist -> {items}. S DELETE /waitlist/:id
 *  Windows: morning (open to 12), midday (12 to 3), afternoon (3 to 6), evening (6 to close). */
export type DayWindow = "morning" | "midday" | "afternoon" | "evening";
export interface WaitlistItem {
  id: string;
  date: string;
  services: string;
  staff: { id: string; name: string } | null;
  windows: DayWindow[];
  status: "waiting" | "offered" | "booked" | "left" | "expired";
  /** People ahead for the same day. */
  ahead: number;
  offer: { id: string; staffId: string; staffName: string; start: string; end: string; priceMinor: number; expiresAt: string } | null;
}
/** S POST /offers/:id/take -> Appointment (booked). S POST /offers/:id/pass -> WaitlistItem.
 *  An offer opens when a booking in the window is cancelled, moved or marked no-show ahead of time. It lasts 15 minutes, then goes to the next person. */

/** S GET /availability/group?date&together=1&people=<json [{serviceIds, staff}]> -> GroupOptions.
 *  S POST /appointments/group {start, together, people: [{name, serviceIds, staff}], idempotencyKey} -> 201 {groupId, appointments: Appointment[]} (all held, or none).
 *  S POST /groups/:id/confirm -> {appointments}. 2 to 4 people, salon only. people[0] is the account holder. */
export interface GroupOptions {
  options: { start: string; seats: { staffId: string; staffName: string; start: string; end: string; priceMinor: number }[]; totalMinor: number }[];
}

/** Lengths in millimetres, from the neckline up. */
export interface Cut {
  id: string;
  appointmentId: string | null;
  title: string;
  staff: { id: string; name: string };
  at: string;
  neckMm: number;
  sidesFromMm: number;
  sidesToMm: number;
  topMm: number;
  beardMm: number | null;
  note: string;
}
/** S GET /me/cuts -> {cuts}. S PUT /appointments/:id/cut {title, neckMm, sidesFromMm, sidesToMm, topMm, beardMm, note} (own barber or shop) -> Cut. */

/** S GET /customers/:id/card (shop side, or a barber who has a booking with him) -> CustomerCard. S PUT /customers/:id/card {skinNote?, preferences?} */
export interface CustomerCard {
  id: string;
  name: string;
  phone: string | null;
  visits: number;
  noShows: number;
  lateCancels: number;
  lastVisit: string | null;
  usualTipPercent: number | null;
  skinNote: string;
  preferences: string;
  cuts: Cut[];
  packs: MyPack[];
}
/** S PUT /appointments/:id/note {note} (the customer, up to 300 characters) -> Appointment. S POST /appointments/:id/coming (customer says yes) -> Appointment. */
/** S POST /appointments/:id/inside | /outside (barber on an accepted home visit) -> Appointment. */

/** S GET /today (owner/admin/desk) -> ShopToday. Money fields are null without the reports grant. */
export interface ShopToday {
  date: string;
  now: string;
  takenMinor: number | null;
  /** Taken plus what is still booked today. */
  expectedMinor: number | null;
  lastWeekByNowMinor: number | null;
  visitsDone: number;
  closed: boolean;
  needs: Need[];
  chairs: { staffId: string; name: string; state: "free" | "busy" | "off"; until: string | null; done: number; busy: { start: string; end: string; status: string }[]; working: { start: string; end: string }[] }[];
}
export interface Need {
  kind: "gap" | "unconfirmed" | "review" | "time_off" | "unpaid" | "late" | "home_check" | "low_stock" | "not_closed";
  title: string;
  detail: string;
  /** What the kind points at: appointment, review, time off, date... */
  refId: string | null;
  /** Short figure for the margin: a time, a count. */
  figure: string;
}

/** S GET /gaps?date (outreach grant) -> Gaps. */
export interface Gaps {
  date: string;
  emptyMin: number;
  chairs: { staffId: string; name: string; working: { start: string; end: string }[]; busy: { start: string; end: string }[]; gaps: { start: string; end: string }[] }[];
  audience: { key: "due" | "waitlist" | "lapsed"; count: number; canText: number }[];
  suggestedText: string;
}
/** S POST /outreach {date?, audiences, staffId?, text, preview: boolean} -> {willSend, sent, skipped: {noConsent, tooSoon, noPhone}}.
 *  Only people who turned news on, or who joined the waitlist for that date. Never more than 2 in 30 days. Text up to 300 characters.
 *  S GET /due?staffId= (barber: own) -> {due: DueCustomer[]} */
export interface DueCustomer {
  customerId: string;
  name: string;
  weeksSince: number;
  usualWeeks: number;
  staffId: string;
  canText: boolean;
}
/** S GET /reports/heat?weeks=4 (reports) -> {hours: number[], days: {weekday, fill: (number|null)[]}[]}: fill 0..1, null when closed. */

/** S GET /staff/:id/growth?weeks=12 (evaluation grant, or the barber himself) -> Growth. */
export interface Growth {
  staffId: string;
  name: string;
  weeks: { from: string; cut: number | null; beard: number | null; service: number | null; returning: number | null; booked: number | null; onTime: number | null; visits: number }[];
  median: { cut: number | null; beard: number | null; service: number | null; returning: number | null; booked: number | null; onTime: number | null };
  quote: { text: string; by: string } | null;
  agreements: Agreement[];
}
/** S POST /staff/:id/agreements {text, due?} (evaluation grant). S PATCH /agreements/:id {done?, text?, due?} (either side may tick done). */
export interface Agreement {
  id: string;
  text: string;
  due: string | null;
  done: boolean;
}

/** S GET /reviews?filter=all|unanswered|low (owner/admin) -> {reviews}. S POST /reviews/:id/reply {text}. S POST /reviews/:id/hide {reason} | /show */
export interface ReviewRow {
  id: string;
  appointmentId: string;
  by: string;
  staff: { id: string; name: string };
  services: string;
  at: string;
  cut: number | null;
  beard: number | null;
  service: number;
  comment: string;
  reply: string | null;
  hidden: boolean;
  bookedAt: string;
  startedAt: string | null;
}

// ================================================================== money (routes/money.ts)

export type TenderMethod = "cash" | "card" | "transfer" | "other" | "gift_card";

/** S POST /appointments/:id/checkout CheckoutInput -> {receipt: Receipt, appointment: Appointment}. The visit must be completed or in_chair (it is completed first).
 *  Tenders must add up to what is due. A pack visit covers the pack's service only. The older /payments route keeps working. */
export interface CheckoutInput {
  tipMinor: number;
  discountMinor?: number;
  /** Extra services done in the chair. */
  addServiceIds?: string[];
  products?: { productId: string; qty: number }[];
  customerPackId?: string;
  tenders: { method: TenderMethod; amountMinor: number; giftCode?: string }[];
  collectedBy?: "salon" | "barber";
}
/** S POST /appointments/:id/quote (same body without tenders) -> CheckoutQuote */
export interface CheckoutQuote {
  lines: { label: string; amountMinor: number; kind: "service" | "callout" | "product" | "discount" | "pack" | "tip" }[];
  dueMinor: number;
  packs: MyPack[];
}
/** S GET /appointments/:id/receipt (the customer or shop side) -> Receipt */
export interface Receipt {
  number: string;
  salon: { name: string; address: string };
  at: string;
  staffName: string;
  customerName: string;
  lines: CheckoutQuote["lines"];
  totalMinor: number;
  tax: { label: string; percent: number; number: string; amountMinor: number } | null;
  tenders: { method: TenderMethod; amountMinor: number }[];
  refundedMinor: number;
  /** Completed visits by this customer here, this one included. */
  visitNo: number;
  currency: string;
}

/** S GET /day?date (closing grant or reports) -> DaySheet. */
export interface DaySheet {
  date: string;
  currency: string;
  /** Set once closed: figures below are the signed ones. */
  close: { closedAt: string; closedBy: string; countedMinor: number; note: string; canReopen: boolean } | null;
  unresolved: { id: string; at: string; customer: string; staffName: string; services: string; status: string; totalMinor: number; reason: "not_arrived" | "in_chair" | "unpaid" }[];
  visits: number;
  noShows: number;
  servicesMinor: number;
  tipsMinor: number;
  productsMinor: number;
  packsAndGiftsMinor: number;
  discountsMinor: number;
  refundsMinor: number;
  /** Money that came in today, all methods except gift cards already paid for. */
  takenMinor: number;
  byMethod: { method: TenderMethod; amountMinor: number }[];
  floatMinor: number;
  /** Float plus cash the salon took, less cash refunds. */
  expectedCashMinor: number;
  staff: { staffId: string; name: string; visits: number; servicesMinor: number; tipsMinor: number; shareMinor: number; productShareMinor: number; getsMinor: number; deal: "share" | "rent" | "wage"; dealLabel: string }[];
  teamGetsMinor: number;
  salonKeepsMinor: number;
}
/** S POST /day/close {date, floatMinor, countedMinor, note?} (closing grant) -> DaySheet. 409 visits_open with unresolved visits, 409 already_closed,
 *  400 note_required when the count differs. Not for a future day. Once closed, money for that day is locked (409 day_closed).
 *  S POST /day/reopen {date, reason} (owner, within 24 hours) -> DaySheet.
 *  S GET /days?month=YYYY-MM (reports) -> {days: {date, takenMinor, visits, closed, differenceMinor}[], totalMinor} */

/** S POST /refunds {appointmentId, amountMinor, bearer: "both"|"salon", method, reason} (refunds grant) -> Receipt. Never more than was paid. */

/** S GET /products (shop side) -> {products}. S POST /products, S PATCH /products/:id (prices grant). S POST /products/:id/stock {delta, reason: "delivery"|"shop_use"|"count"} (shop side). */
export interface Product {
  id: string;
  name: string;
  barcode: string | null;
  priceMinor: number | null;
  stock: number;
  reorderAt: number;
  soldThisMonth: number;
  active: boolean;
}
/** S POST /sales {items: {productId, qty}[], staffId?, tenders} -> 201 {saleId, totalMinor}: products over the counter. */

/** S GET /packs (public) -> {packs}. S POST /packs, S PATCH /packs/:id (prices grant). S POST /packs/:id/sell {customerId, tenders} (shop side) -> MyPack.
 *  S GET /me/packs -> {packs: MyPack[]} */
export interface Pack {
  id: string;
  name: string;
  serviceId: string;
  serviceName: string;
  visits: number;
  priceMinor: number;
  /** What the same visits cost one by one. */
  insteadOfMinor: number;
  validDays: number;
  active: boolean;
}
export interface MyPack {
  id: string;
  name: string;
  serviceId: string;
  serviceName: string;
  visits: number;
  left: number;
  expiresAt: string;
}
/** S POST /gift-cards {amountMinor, toName, toPhone?, message?, tenders} (shop side) -> 201 GiftCard (texts the code when a phone is given). S GET /gift-cards/:code (shop side) -> GiftCard */
export interface GiftCard {
  code: string;
  amountMinor: number;
  balanceMinor: number;
  toName: string;
}

/** S GET /pay-deals (owner) -> {deals: PayDeal[]}. S PUT /pay-deals/:staffId {deal, commissionPercent?, productPercent?, rentWeekMinor?, wageDayMinor?, wageTargetMinor?, wageAbovePercent?} -> {deals}
 *  Applies to visits paid from then on.
 *  409 deal_day_started when a change of kind would mix two deals in one day: he already has paid visits today. */
export interface PayDeal {
  staffId: string;
  name: string;
  deal: "share" | "rent" | "wage";
  commissionPercent: number;
  productPercent: number;
  rentWeekMinor: number;
  wageDayMinor: number;
  wageTargetMinor: number;
  wageAbovePercent: number;
  lastWeek: { salesMinor: number; tipsMinor: number; getsMinor: number; keepsMinor: number };
}
/** S POST /ledger/settle {staffId} (owner, or admin with team) -> existing ledger shape. Marks everything owed to and by this barber as paid out.
 *  S GET /reports/export?from&to (reports) -> text/csv, one row per tender with date, kind, barber, services, amounts, tax. */

/** S PUT /manage/rates {staffId, serviceId, place: "salon"|"home"|null, priceMinor: number|null} (prices grant) -> {ok}.
 *  A barber's own price. place null = anywhere. priceMinor null removes it. A solo owner sets his own. (routes/money.ts) */

/** S POST /appointments/:id/no-show accepts {waiveFee?: true} (shop side only): marks the no-show and charges nothing. (services/booking.ts) */

/** Barbers and their own chair (these widen the notes above):
 *  Appointment DTO carries `startedAt: string | null`.
 *  S GET /my-chair/requests (barber) -> {appointments}: home visits still waiting for his answer, any day. (routes/people.ts)
 *  S GET /products and S GET /gift-cards/:code are open to any staff role, because a barber takes payment himself.
 *  S POST /line/:id/assign: a barber may move an entry that waits for him or for anyone. Opening and closing the line stays shop side.
 *  S POST /outreach: a barber may text only his own due customers (audiences ["due"], his own staffId). Optional customerIds narrows any call to those people.
 *  The news opt-in and the 2-per-30-days limit hold for everybody.
 *  /inside on a home visit also starts it (in_chair). /outside does not finish it; checkout does. */
