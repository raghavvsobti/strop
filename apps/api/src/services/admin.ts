import {
  POLICY_KEYS,
  type PolicyKey,
  PolicyError,
  platformDefaults,
  resolvePolicy,
  STAFF_OVERRIDABLE,
  validatePolicyValue,
} from "@strop/domain";
import { DateTime } from "luxon";
import type { Access, Tenant } from "../context.js";
import { isManager, requireManager, requireUser } from "../context.js";
import { type Db, many, one } from "../db.js";
import { badRequest, forbidden } from "../errors.js";
import { freeIntervals } from "@strop/domain";
import { appointmentDto } from "./booking.js";
import { closures, mainBranch, openingHours, policyLayers, staffSchedule } from "./catalog.js";

/** Day calendar. Managers see every barber; a barber sees his own column. */
export async function calendar(db: Db, access: Access, date: string) {
  requireUser(access);
  if (!isManager(access) && !access.staffId) throw forbidden();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw badRequest("invalid_date", "Date must be YYYY-MM-DD");
  const branch = await mainBranch(db);
  const day = DateTime.fromISO(date, { zone: branch.timezone });
  const staff = await many<{ id: string; display_name: string }>(
    db,
    `SELECT id, display_name FROM staff WHERE active AND branch_id = $1 ${isManager(access) ? "" : "AND id = $2"} ORDER BY sort, display_name`,
    isManager(access) ? [branch.id] : [branch.id, access.staffId],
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

/** Income from paid visits in a local date range, inclusive. */
export async function incomeReport(db: Db, access: Access, from: string, to: string) {
  requireManager(access, "reports");
  const branch = await mainBranch(db);
  const start = DateTime.fromISO(from, { zone: branch.timezone });
  const end = DateTime.fromISO(to, { zone: branch.timezone }).plus({ days: 1 });
  if (!start.isValid || !end.isValid || end <= start) throw badRequest("invalid_range", "Pick a valid date range");
  const params = [start.toJSDate(), end.toJSDate()];
  const totals = await one<Record<string, number>>(
    db,
    `SELECT count(*)::int AS visits, coalesce(sum(p.amount_minor),0)::bigint AS income_minor,
            coalesce(sum(p.tip_minor),0)::bigint AS tips_minor, coalesce(sum(p.salon_minor),0)::bigint AS salon_minor,
            coalesce(sum(p.barber_minor),0)::bigint AS barber_minor
       FROM payment p JOIN appointment a ON a.id = p.appointment_id
      WHERE a.service_start >= $1 AND a.service_start < $2`,
    params,
  );
  const byStaff = await many(
    db,
    `SELECT s.id AS "staffId", s.display_name AS name, count(*)::int AS visits,
            sum(p.amount_minor)::bigint AS "incomeMinor", sum(p.tip_minor)::bigint AS "tipsMinor"
       FROM payment p JOIN appointment a ON a.id = p.appointment_id JOIN staff s ON s.id = a.staff_id
      WHERE a.service_start >= $1 AND a.service_start < $2 GROUP BY s.id, s.display_name ORDER BY name`,
    params,
  );
  const byService = await many(
    db,
    `SELECT i.name, count(*)::int AS count, sum(i.price_minor)::bigint AS "incomeMinor"
       FROM appointment_item i JOIN appointment a ON a.id = i.appointment_id JOIN payment p ON p.appointment_id = a.id
      WHERE a.service_start >= $1 AND a.service_start < $2 GROUP BY i.name ORDER BY "incomeMinor" DESC`,
    params,
  );
  const byMethod = await many(
    db,
    `SELECT p.method, count(*)::int AS count, sum(p.amount_minor + p.tip_minor)::bigint AS "amountMinor"
       FROM payment p JOIN appointment a ON a.id = p.appointment_id
      WHERE a.service_start >= $1 AND a.service_start < $2 GROUP BY p.method ORDER BY p.method`,
    params,
  );
  const reliability = await one<{ booked: number; no_shows: number }>(
    db,
    `SELECT count(*) FILTER (WHERE status IN ('booked','checked_in','in_chair','completed','no_show'))::int AS booked,
            count(*) FILTER (WHERE status = 'no_show')::int AS no_shows
       FROM appointment WHERE service_start >= $1 AND service_start < $2`,
    params,
  );
  return {
    from,
    to,
    currency: (await one<{ currency: string }>(db, "SELECT currency FROM appointment LIMIT 1"))?.currency?.trim() ?? null,
    totals: {
      visits: totals!.visits,
      incomeMinor: totals!.income_minor,
      tipsMinor: totals!.tips_minor,
      salonMinor: totals!.salon_minor,
      barberMinor: totals!.barber_minor,
    },
    byStaff,
    byService,
    byMethod,
    noShowRate: reliability && reliability.booked > 0 ? reliability.no_shows / reliability.booked : 0,
  };
}

/** Unsettled balance per barber. Positive: the salon owes the barber. */
export async function ledger(db: Db, access: Access) {
  requireUser(access);
  const manager = isManager(access);
  if (!manager && !access.staffId) throw forbidden();
  const rows = await many<{ staffId: string; name: string; balanceMinor: number; entries: number }>(
    db,
    `SELECT s.id AS "staffId", s.display_name AS name,
            coalesce(sum(CASE WHEN l.direction = 'salon_owes_barber' THEN l.amount_minor ELSE -l.amount_minor END), 0)::bigint AS "balanceMinor",
            count(l.id)::int AS entries
       FROM staff s LEFT JOIN ledger_entry l ON l.staff_id = s.id AND l.settled_at IS NULL
      WHERE s.active ${manager ? "" : "AND s.id = $1"}
      GROUP BY s.id, s.display_name ORDER BY s.display_name`,
    manager ? [] : [access.staffId],
  );
  return { balances: rows };
}

export async function setTheme(db: Db, tenant: Tenant, access: Access, theme: { base: string; accent?: string }) {
  requireManager(access);
  if (!["ink", "chalk", "moss", "clay"].includes(theme.base)) throw badRequest("invalid_theme", "Pick Ink, Chalk, Moss or Clay");
  if (theme.accent && !/^#[0-9a-fA-F]{6}$/.test(theme.accent)) throw badRequest("invalid_accent", "Accent must be a hex color like #FF4B1F");
  // Tenant is outside row level security; only this tenant's row is touched.
  await db.query("UPDATE tenant SET theme = $2 WHERE id = $1", [tenant.id, JSON.stringify(theme)]);
  return { theme };
}
