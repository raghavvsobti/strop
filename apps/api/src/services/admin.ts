import {
  LAYOUT_NAMES,
  POLICY_KEYS,
  THEME_NAMES,
  type PolicyKey,
  PolicyError,
  platformDefaults,
  resolvePolicy,
  STAFF_OVERRIDABLE,
  validatePolicyValue,
} from "@strop/domain";
import { DateTime } from "luxon";
import type { Access, Tenant } from "../context.js";
import { isManager, isShopSide, requireGrant, requireManager, requireUser } from "../context.js";
import { type Db, many, one } from "../db.js";
import { badRequest, forbidden } from "../errors.js";
import { freeIntervals } from "@strop/domain";
import { appointmentDto } from "./booking.js";
import { closures, mainBranch, openingHours, policyLayers, staffSchedule } from "./catalog.js";
import { byMethod, figures, getsOf, takenOf, total } from "./day.js";
import { postRent } from "./deals.js";

/** Day calendar. Managers see every barber; a barber sees his own column. */
export async function calendar(db: Db, access: Access, date: string) {
  requireUser(access);
  if (!isShopSide(access) && !access.staffId) throw forbidden();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw badRequest("invalid_date", "Date must be YYYY-MM-DD");
  const branch = await mainBranch(db);
  const day = DateTime.fromISO(date, { zone: branch.timezone });
  const staff = await many<{ id: string; display_name: string }>(
    db,
    `SELECT id, display_name FROM staff WHERE active AND branch_id = $1 ${isShopSide(access) ? "" : "AND id = $2"} ORDER BY sort, display_name`,
    isShopSide(access) ? [branch.id] : [branch.id, access.staffId],
  );
  const ids = await many<{ id: string }>(
    db,
    `SELECT id FROM appointment
      WHERE service_start >= $1 AND service_start < $2 AND staff_id = ANY($3)
        AND status NOT IN ('expired') ORDER BY service_start`,
    [day.toJSDate(), day.plus({ days: 1 }).toJSDate(), staff.map((s) => s.id)],
  );
  const appointments = [];
  for (const r of ids) appointments.push(await appointmentDto(db, r.id, access));
  // Working time per barber that day: salon hours, shift and time off. Bookings are not subtracted.
  const from = day.minus({ days: 1 }).toJSDate();
  const to = day.plus({ days: 2 }).toJSDate();
  const hours = await openingHours(db, branch.id);
  const closed = await closures(db, branch.id, from, to);
  const columns = [];
  for (const s of staff) {
    const sched = await staffSchedule(db, s.id, from, to);
    const working = freeIntervals({
      date,
      timezone: branch.timezone,
      openingHours: hours,
      closures: closed,
      shifts: sched.shifts,
      shiftOverrides: sched.overrides,
      timeOff: sched.timeOff,
      durationMin: 1,
      now: Date.now(),
    }).map((i) => ({ start: new Date(i.start).toISOString(), end: new Date(i.end).toISOString() }));
    columns.push({ id: s.id, name: s.display_name, working });
  }
  return { date, timezone: branch.timezone, staff: columns, appointments };
}

export async function getPolicies(db: Db, access: Access) {
  const layers = await policyLayers(db);
  const canManage = access.role === "owner" || (access.role === "admin" && access.grants.policies);
  if (!canManage && !access.staffId) throw forbidden();
  const staff = await many<{ id: string; display_name: string; commission_bps: number }>(db, "SELECT id, display_name, commission_bps FROM staff WHERE active ORDER BY sort");
  const visibleStaff = canManage ? staff : staff.filter((s) => s.id === access.staffId);
  return {
    defaults: platformDefaults(),
    salon: layers.salon,
    effective: resolvePolicy(layers.salon),
    staffOverridable: STAFF_OVERRIDABLE,
    staff: visibleStaff.map((s) => ({
      id: s.id,
      name: s.display_name,
      commissionBps: s.commission_bps,
      overrides: layers.staff.get(s.id) ?? {},
      effective: resolvePolicy(layers.salon, layers.staff.get(s.id)),
    })),
  };
}

/** Set one policy value. A null value removes the setting so the next layer applies. */
export async function setPolicy(
  db: Db,
  tenant: Tenant,
  access: Access,
  input: { key: string; value: unknown; staffId?: string | null },
) {
  const userId = requireUser(access);
  if (!(POLICY_KEYS as string[]).includes(input.key)) throw badRequest("unknown_setting", "Unknown setting");
  const key = input.key as PolicyKey;
  const staffId = input.staffId ?? null;
  const layers = await policyLayers(db);
  if (staffId) {
    if (!STAFF_OVERRIDABLE.includes(key)) throw badRequest("not_overridable", "This setting is the same for every barber");
    const own = access.staffId === staffId;
    const managerOk = access.role === "owner" || (access.role === "admin" && access.grants.policies);
    const allowed = resolvePolicy(layers.salon)["home.barberOverride"] === "allowed";
    if (!managerOk && !(own && allowed)) throw forbidden("The salon has locked this setting");
  } else {
    requireManager(access, "policies");
  }
  if (input.value === null) {
    await db.query("DELETE FROM policy WHERE key = $1 AND staff_id IS NOT DISTINCT FROM $2", [key, staffId]);
  } else {
    let value: unknown;
    try {
      value = validatePolicyValue(key, input.value, tenant.limits);
    } catch (e) {
      if (e instanceof PolicyError) throw badRequest("invalid_setting", e.message, { key: e.key });
      throw e;
    }
    await db.query(
      `INSERT INTO policy (tenant_id, staff_id, key, value, updated_by) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (tenant_id, staff_id, key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [tenant.id, staffId, key, JSON.stringify(value), userId],
    );
  }
  return getPolicies(db, access);
}

/**
 * Income for a range of business days, inclusive. Same rows and same sums as the day sheets:
 * salonMinor + barberMinor = takenMinor, whatever was sold and however it was paid.
 */
export async function incomeReport(db: Db, access: Access, from: string, to: string) {
  requireGrant(access, "reports");
  const start = DateTime.fromISO(from);
  const end = DateTime.fromISO(to);
  if (!start.isValid || !end.isValid || end < start) throw badRequest("invalid_range", "Pick a valid date range");
  const f = await figures(db, from, to);
  const names = await many<{ id: string; display_name: string }>(db, "SELECT id, display_name FROM staff ORDER BY display_name");
  const byStaff = names.flatMap((n) => {
    const rows = f.staff.filter((s) => s.staffId === n.id);
    if (!rows.length) return [];
    return [{
      staffId: n.id,
      name: n.display_name,
      visits: total(rows, (r) => r.visits),
      incomeMinor: total(rows, (r) => r.servicesMinor - r.discountsMinor),
      tipsMinor: total(rows, (r) => r.tipsMinor),
      getsMinor: total(rows, getsOf),
    }];
  });
  // Before discounts. A service a pack covered counts as done but not as money: the pack was paid for when it was bought.
  const byService = await many(
    db,
    `SELECT name, sum(n)::int AS count, sum(minor)::bigint AS "incomeMinor" FROM (
       SELECT i.name, 1 AS n, i.price_minor AS minor
         FROM appointment_item i JOIN payment p ON p.appointment_id = i.appointment_id WHERE p.business_date BETWEEN $1 AND $2
       UNION ALL
       SELECT (SELECT i.name FROM appointment_item i WHERE i.appointment_id = p.appointment_id AND i.service_id = cp.service_id LIMIT 1), 0, -p.pack_minor
         FROM payment p JOIN customer_pack cp ON cp.id = p.customer_pack_id WHERE p.business_date BETWEEN $1 AND $2
     ) x GROUP BY name ORDER BY "incomeMinor" DESC, name`,
    [from, to],
  );
  const zone = (await mainBranch(db)).timezone;
  const reliability = await one<{ booked: number; no_shows: number }>(
    db,
    `SELECT count(*) FILTER (WHERE status IN ('booked','checked_in','in_chair','completed','no_show'))::int AS booked,
            count(*) FILTER (WHERE status = 'no_show')::int AS no_shows
       FROM appointment WHERE service_start >= $1 AND service_start < $2`,
    [DateTime.fromISO(from, { zone }).toJSDate(), DateTime.fromISO(to, { zone }).plus({ days: 1 }).toJSDate()],
  );
  const rent = await one<{ n: number }>(db, "SELECT coalesce(sum(amount_minor), 0)::bigint AS n FROM ledger_entry WHERE reason = 'rent' AND business_date BETWEEN $1 AND $2", [from, to]);
  const takenMinor = takenOf(f);
  const barberMinor = total(f.staff, getsOf);
  return {
    from,
    to,
    currency: (await one<{ currency: string }>(db, "SELECT currency FROM tenant WHERE id = app_tenant()"))?.currency.trim() ?? null,
    totals: {
      visits: total(f.staff, (s) => s.visits),
      /** Visits as charged, after discounts, without tips. */
      incomeMinor: total(f.staff, (s) => s.servicesMinor - s.discountsMinor),
      tipsMinor: total(f.staff, (s) => s.tipsMinor),
      salonMinor: takenMinor - barberMinor,
      barberMinor,
      discountsMinor: total(f.staff, (s) => s.discountsMinor),
      productsMinor: total(f.sales.filter((s) => s.kind === "product"), (s) => s.totalMinor),
      packsAndGiftsMinor: total(f.sales.filter((s) => s.kind !== "product"), (s) => s.totalMinor),
      refundsMinor: total(f.refunds, (r) => r.amountMinor),
      takenMinor,
      /** Chair rent that came due. Owed by barbers, so it is not in takenMinor. */
      rentDueMinor: rent!.n,
    },
    byStaff,
    byService,
    byMethod: byMethod(f),
    noShowRate: reliability && reliability.booked > 0 ? reliability.no_shows / reliability.booked : 0,
  };
}

/** Unsettled balance per barber. Positive: the salon owes the barber. */
export async function ledger(db: Db, access: Access) {
  requireUser(access);
  const manager = isManager(access);
  if (!manager && !access.staffId) throw forbidden();
  await postRent(db);
  const rows = await many<{ staffId: string; name: string; balanceMinor: number; entries: number }>(
    db,
    `SELECT s.id AS "staffId", s.display_name AS name,
            coalesce(sum(CASE WHEN l.direction = 'salon_owes_barber' THEN l.amount_minor ELSE -l.amount_minor END), 0)::bigint AS "balanceMinor",
            count(l.id)::int AS entries
       FROM staff s LEFT JOIN ledger_entry l ON l.staff_id = s.id AND l.settled_at IS NULL
      ${manager ? "" : "WHERE s.id = $1"}
      GROUP BY s.id, s.display_name HAVING s.active OR count(l.id) > 0 ORDER BY s.display_name`,
    manager ? [] : [access.staffId],
  );
  return { balances: rows };
}

export async function setTheme(db: Db, tenant: Tenant, access: Access, theme: { base: string; accent?: string; layout?: string }) {
  requireGrant(access, "look");
  if (!(THEME_NAMES as readonly string[]).includes(theme.base)) throw badRequest("invalid_theme", "Pick one of the ten themes");
  if (theme.layout && !(LAYOUT_NAMES as readonly string[]).includes(theme.layout)) throw badRequest("invalid_layout", "Pick one of the five layouts");
  if (theme.accent && !/^#[0-9a-fA-F]{6}$/.test(theme.accent)) throw badRequest("invalid_accent", "Accent must be a hex color like #FF4B1F");
  // Tenant is outside row level security; only this tenant's row is touched.
  await db.query("UPDATE tenant SET theme = $2 WHERE id = $1", [tenant.id, JSON.stringify(theme)]);
  return { theme };
}
