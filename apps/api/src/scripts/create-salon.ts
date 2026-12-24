import { readFile } from "node:fs/promises";
import { DateTime } from "luxon";
import pg from "pg";
import { z } from "zod";
import { config } from "../config.js";
import { LAYOUT_NAMES, POLICY_KEYS, THEME_NAMES, validatePolicyValue, type PolicyKey } from "@strop/domain";

const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/, "Use HH:MM, like 09:30");
const Days = z.array(z.number().int().min(1).max(7)).min(1);
const Phone = z.string().regex(/^\+[1-9]\d{6,14}$/, "Use the full number with country code, like +971501234567");

export const SalonFile = z.object({
  name: z.string().min(2).max(80),
  slug: z.string().regex(/^[a-z0-9][a-z0-9-]{1,40}$/, "Lower case letters, numbers and dashes only"),
  kind: z.enum(["salon", "solo"]).default("salon"),
  timezone: z.string().refine((zone) => DateTime.now().setZone(zone).isValid, "Unknown time zone, use one like Asia/Dubai"),
  currency: z.string().length(3).transform((c) => c.toUpperCase()),
  address: z.string().max(200).default(""),
  phone: z.string().max(20).default(""),
  theme: z.object({ base: z.enum(THEME_NAMES), accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), layout: z.enum(LAYOUT_NAMES).optional() }).default({ base: "ledger" }),
  owner: z.object({ phone: Phone, name: z.string().min(1) }),
  hours: z.array(z.object({ days: Days, opens: Time, closes: Time })).min(1),
  services: z
    .array(
      z.object({
        name: z.string().min(1),
        kind: z.enum(["main", "addon"]).default("main"),
        durationMin: z.number().int().positive(),
        bufferMin: z.number().int().min(0).default(5),
        price: z.number().min(0),
        bookableAlone: z.boolean().default(true),
      }),
    )
    .min(1),
  barbers: z
    .array(
      z.object({
        name: z.string().min(1),
        phone: Phone,
        commissionPercent: z.number().min(0).max(100).default(60),
        shifts: z.array(z.object({ days: Days, from: Time, to: Time })).min(1),
        services: z.array(z.string()).optional(),
        homeVisits: z
          .object({
            lat: z.number(),
            lng: z.number(),
            radiusKm: z.number().positive().default(10),
            calloutFee: z.number().min(0).default(0),
            minOrder: z.number().min(0).default(0),
            travelMin: z.number().int().min(0).default(30),
            autoAccept: z.boolean().default(false),
            hours: z.array(z.object({ days: Days, opens: Time, closes: Time })).min(1),
          })
          .optional(),
      }),
    )
    .default([]),
  policies: z.record(z.string(), z.unknown()).default({}),
});
export type SalonFile = z.infer<typeof SalonFile>;

function minorUnits(currency: string): number {
  return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
}

/** Create one salon or master barber account from a description. Fails if the slug is taken. */
export async function createSalon(raw: unknown, url = config.databaseOwnerUrl) {
  const data = SalonFile.parse(raw);
  const digits = minorUnits(data.currency);
  const money = (major: number) => Math.round(major * 10 ** digits);
  for (const [key, value] of Object.entries(data.policies)) {
    if (!(POLICY_KEYS as string[]).includes(key)) throw new Error(`Unknown policy ${key}`);
    validatePolicyValue(key as PolicyKey, value);
  }
  if (data.kind === "solo" && data.barbers.length > 1) throw new Error("A master barber account has one barber: the owner");

  const c = new pg.Client({ connectionString: url });
  await c.connect();
  const q = async (sql: string, params: unknown[] = []) => (await c.query(sql, params)).rows;
  const id = async (sql: string, params: unknown[] = []) => (await q(sql, params))[0]!.id as string;
  try {
    await c.query("BEGIN");
    if ((await q("SELECT 1 FROM tenant WHERE slug = $1", [data.slug])).length) throw new Error(`The code ${data.slug} is already used`);
    const plan =
      (await q("SELECT id FROM plan WHERE name = 'Standard'"))[0]?.id ??
      (await id(`INSERT INTO plan (name, limits) VALUES ('Standard', '{"maxFeeBps":5000,"maxFeeMinor":10000,"maxSalonShareBps":5000}') RETURNING id`));
    const user = async (phone: string, name: string) =>
      id(`INSERT INTO app_user (phone, name) VALUES ($1, $2) ON CONFLICT (phone) DO UPDATE SET name = CASE WHEN app_user.name = '' THEN EXCLUDED.name ELSE app_user.name END RETURNING id`, [phone, name]);
    const t = await id(
      "INSERT INTO tenant (kind, name, slug, plan_id, currency, theme) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
      [data.kind, data.name, data.slug, plan, data.currency, JSON.stringify(data.theme)],
    );
    // Row level security applies to the owner too: the rows below belong to this tenant.
    await q("SELECT set_config('app.tenant_id', $1, true)", [t]);
    const branch = await id("INSERT INTO branch (tenant_id, name, timezone, address, phone) VALUES ($1,$2,$3,$4,$5) RETURNING id", [
      t, data.name, data.timezone, data.address, data.phone,
    ]);
    for (const h of data.hours) for (const d of h.days) {
      await q("INSERT INTO opening_hours (tenant_id, branch_id, weekday, opens, closes) VALUES ($1,$2,$3,$4,$5)", [t, branch, d, h.opens, h.closes]);
    }
    const ownerId = await user(data.owner.phone, data.owner.name);
    const ownerMembership = await id("INSERT INTO membership (tenant_id, user_id, role) VALUES ($1,$2,'owner') RETURNING id", [t, ownerId]);

    const serviceIds = new Map<string, string>();
    let sort = 0;
    for (const s of data.services) {
      serviceIds.set(
        s.name,
        await id(
          "INSERT INTO service (tenant_id, name, kind, bookable_alone, duration_min, buffer_min, price_minor, sort) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id",
          [t, s.name, s.kind, s.bookableAlone, s.durationMin, s.bufferMin, money(s.price), sort++],
        ),
      );
    }
    sort = 0;
    for (const b of data.barbers) {
      const userId = await user(b.phone, b.name);
      const isOwner = userId === ownerId;
      const membership = isOwner
        ? ownerMembership
        : await id("INSERT INTO membership (tenant_id, user_id, role) VALUES ($1,$2,'barber') RETURNING id", [t, userId]);
      const staff = await id(
        "INSERT INTO staff (tenant_id, membership_id, user_id, branch_id, display_name, commission_bps, sort) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id",
        [t, membership, userId, branch, b.name, Math.round(b.commissionPercent * 100), sort++],
      );
      for (const s of b.shifts) for (const d of s.days) {
        await q("INSERT INTO shift (tenant_id, staff_id, weekday, starts, ends) VALUES ($1,$2,$3,$4,$5)", [t, staff, d, s.from, s.to]);
      }
      for (const name of b.services ?? [...serviceIds.keys()]) {
        const sid = serviceIds.get(name);
        if (!sid) throw new Error(`${b.name} lists a service that does not exist: ${name}`);
        await q("INSERT INTO staff_service (tenant_id, staff_id, service_id) VALUES ($1,$2,$3)", [t, staff, sid]);
      }
      if (b.homeVisits) {
        const h = b.homeVisits;
        const hours = h.hours.flatMap((x) => x.days.map((weekday) => ({ weekday, opens: x.opens, closes: x.closes })));
        await q(
          `INSERT INTO home_profile (staff_id, tenant_id, enabled, base_lat, base_lng, radius_km, callout_fee_minor, min_order_minor, travel_buffer_min, auto_accept, home_hours)
           VALUES ($1,$2,true,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [staff, t, h.lat, h.lng, h.radiusKm, money(h.calloutFee), money(h.minOrder), h.travelMin, h.autoAccept, JSON.stringify(hours)],
        );
      }
    }
    for (const [key, value] of Object.entries(data.policies)) {
      await q("INSERT INTO policy (tenant_id, key, value) VALUES ($1,$2,$3)", [t, key, JSON.stringify(value)]);
    }
    await c.query("COMMIT");
    return { tenantId: t, slug: data.slug };
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    await c.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const file = process.argv[2];
  if (!file) {
    console.error("Usage: create-salon <file.json>");
    process.exit(1);
  }
  readFile(file, "utf8")
    .then((text) => createSalon(JSON.parse(text)))
    .then(
      (r) => {
        console.log(`Created ${r.slug}. Open it with the salon code: ${r.slug}`);
        process.exit(0);
      },
      (e) => {
        if (e instanceof z.ZodError) {
          console.error("The salon file has problems:\n" + e.issues.map((i) => `- ${i.path.join(".")}: ${i.message}`).join("\n"));
        } else console.error(e instanceof Error ? e.message : e);
        process.exit(1);
      },
    );
}
