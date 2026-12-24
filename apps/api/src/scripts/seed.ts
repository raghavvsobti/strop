import { DateTime } from "luxon";
import pg from "pg";
import { config } from "../config.js";
import { addLife } from "./demo-life.js";

/** Demo data: Halden Barber Co. (salon), Idris Cuts (master barber), sample history for reports. */
/** SEED_EVERY_DAY=1: everyone works all week. For test runs on a Sunday. */
const EVERY_DAY = process.env.SEED_EVERY_DAY === "1";
export const DEMO = {
  /** SEED_ZONE puts the demo shops in another zone, so a test run always finds them open. */
  zone: process.env.SEED_ZONE || "America/New_York",
  phones: {
    platform: "+15550100000",
    owner: "+15550100001",
    idris: "+15550100011",
    tomas: "+15550100012",
    kenji: "+15550100013",
    rafael: "+15550100014",
    sam: "+15550100021",
    lena: "+15550100022",
  },
  shop: { lat: 40.7265, lng: -73.9815 },
};

export async function seed(url = config.databaseOwnerUrl, opts: { history?: boolean; now?: Date; weeks?: number; life?: boolean } = {}) {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  const q = async (sql: string, params: unknown[] = []) => (await c.query(sql, params)).rows;
  const id = async (sql: string, params: unknown[] = []) => (await q(sql, params))[0]!.id as string;
  try {
    await c.query("BEGIN");
    const existing = await q("SELECT 1 FROM tenant WHERE slug = 'halden'");
    if (existing.length) {
      await c.query("ROLLBACK");
      return { skipped: true };
    }
    const plan = await id(`INSERT INTO plan (name, limits) VALUES ('Standard', '{"maxFeeBps":5000,"maxFeeMinor":10000,"maxSalonShareBps":5000}') RETURNING id`);
    const user = async (phone: string, name: string) =>
      id("INSERT INTO app_user (phone, name, phone_verified_at) VALUES ($1, $2, now()) RETURNING id", [phone, name]);
    const P = DEMO.phones;
    const u = {
      owner: await user(P.owner, "Maya Halden"),
      idris: await user(P.idris, "Idris Mensah"),
      tomas: await user(P.tomas, "Tomas Varga"),
      kenji: await user(P.kenji, "Kenji Mori"),
      rafael: await user(P.rafael, "Rafael Ortiz"),
      sam: await user(P.sam, "Sam Reyes"),
      lena: await user(P.lena, "Lena Park"),
    };

    // ---------------------------------------------------------------- Halden Barber Co.
    const t = await id(
      `INSERT INTO tenant (kind, name, slug, plan_id, currency, theme) VALUES ('salon', 'Halden Barber Co.', 'halden', $1, 'USD', '{"base":"ledger"}') RETURNING id`,
      [plan],
    );
    // Row level security applies to the owner too: say which tenant the next rows belong to.
    const useTenant = (tenantId: string) => q("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    await useTenant(t);
    const branch = await id(
      "INSERT INTO branch (tenant_id, name, timezone, address, phone) VALUES ($1, 'Halden', $2, '214 Avenue B, New York', '+15550100000') RETURNING id",
      [t, DEMO.zone],
    );
    for (let d = 1; d <= (EVERY_DAY ? 7 : 6); d++) {
      await q("INSERT INTO opening_hours (tenant_id, branch_id, weekday, opens, closes) VALUES ($1, $2, $3, '10:00', '19:00')", [t, branch, d]);
    }
    const member = async (userId: string, role: string) =>
      id("INSERT INTO membership (tenant_id, user_id, role) VALUES ($1, $2, $3) RETURNING id", [t, userId, role]);
    await member(u.owner, "owner");
    const services = {
      cut: await id(`INSERT INTO service (tenant_id, name, kind, duration_min, buffer_min, price_minor, sort) VALUES ($1, 'Cut', 'main', 30, 5, 3800, 1) RETURNING id`, [t]),
      cutBeard: await id(`INSERT INTO service (tenant_id, name, kind, duration_min, buffer_min, price_minor, sort) VALUES ($1, 'Cut + beard', 'main', 45, 5, 5500, 2) RETURNING id`, [t]),
      beard: await id(`INSERT INTO service (tenant_id, name, kind, bookable_alone, duration_min, buffer_min, price_minor, sort) VALUES ($1, 'Beard', 'addon', true, 20, 5, 2400, 3) RETURNING id`, [t]),
      facial: await id(`INSERT INTO service (tenant_id, name, kind, bookable_alone, duration_min, buffer_min, price_minor, sort) VALUES ($1, 'Facial', 'addon', false, 25, 10, 3000, 4) RETURNING id`, [t]),
      kids: await id(`INSERT INTO service (tenant_id, name, kind, duration_min, buffer_min, price_minor, sort) VALUES ($1, 'Kids cut', 'main', 25, 5, 2800, 5) RETURNING id`, [t]),
    };
    const team = [
      { key: "idris", name: "Idris", days: [1, 2, 3, 4, 5, 6], from: "10:00", to: "18:00", sort: 1, all: true },
      { key: "tomas", name: "Tomas", days: [1, 2, 3, 4, 5], from: "11:00", to: "19:00", sort: 2, all: true },
      { key: "kenji", name: "Kenji", days: [2, 3, 4, 5, 6], from: "10:00", to: "18:00", sort: 3, all: false },
      { key: "rafael", name: "Rafael", days: [1, 3, 4, 5, 6], from: "12:00", to: "19:00", sort: 4, all: true },
    ] as const;
    const staff: Record<string, string> = {};
    for (const s of team) {
      const userId = u[s.key];
      const m = await member(userId, "barber");
      staff[s.key] = await id(
        "INSERT INTO staff (tenant_id, membership_id, user_id, branch_id, display_name, commission_bps, sort) VALUES ($1,$2,$3,$4,$5,6000,$6) RETURNING id",
        [t, m, userId, branch, s.name, s.sort],
      );
      for (const d of EVERY_DAY ? [1, 2, 3, 4, 5, 6, 7] : s.days) {
        await q("INSERT INTO shift (tenant_id, staff_id, weekday, starts, ends) VALUES ($1,$2,$3,$4,$5)", [t, staff[s.key], d, s.from, s.to]);
      }
      const offered = s.all ? Object.values(services) : [services.cut, services.cutBeard, services.beard, services.kids];
      for (const sv of offered) await q("INSERT INTO staff_service (tenant_id, staff_id, service_id) VALUES ($1,$2,$3)", [t, staff[s.key], sv]);
    }
    // Idris charges more for his own cut, and more again at home.
    await q("INSERT INTO rate (tenant_id, staff_id, service_id, place, price_minor) VALUES ($1,$2,$3,NULL,4500)", [t, staff.idris, services.cut]);
    await q("INSERT INTO rate (tenant_id, staff_id, service_id, place, price_minor) VALUES ($1,$2,$3,'home',6000)", [t, staff.idris, services.cut]);
    await q("INSERT INTO rate (tenant_id, staff_id, service_id, place, price_minor) VALUES ($1,NULL,$2,'home',3000)", [t, services.beard]);
    const homeHours = JSON.stringify([1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: "09:00", closes: "21:00" })));
    for (const key of ["idris", "rafael"]) {
      await q(
        `INSERT INTO home_profile (staff_id, tenant_id, enabled, base_lat, base_lng, radius_km, callout_fee_minor, min_order_minor, travel_buffer_min, home_hours)
         VALUES ($1, $2, true, $3, $4, 10, 1500, 3000, 30, $5)`,
        [staff[key], t, DEMO.shop.lat, DEMO.shop.lng, homeHours],
      );
    }
    for (const [key, value] of Object.entries({
      "home.salonShare": { kind: "percent", bps: 2000 },
      "collect.home": "barber",
    })) {
      await q("INSERT INTO policy (tenant_id, key, value) VALUES ($1, $2, $3)", [t, key, JSON.stringify(value)]);
    }

    // ---------------------------------------------------------------- Idris Cuts (master barber)
    const solo = await id(
      `INSERT INTO tenant (kind, name, slug, plan_id, currency, theme) VALUES ('solo', 'Idris Cuts', 'idris-cuts', $1, 'USD', '{"base":"moss"}') RETURNING id`,
      [plan],
    );
    await useTenant(solo);
    const soloBranch = await id("INSERT INTO branch (tenant_id, name, timezone) VALUES ($1, 'Idris Cuts', $2) RETURNING id", [solo, DEMO.zone]);
    for (let d = 1; d <= 7; d++) {
      await q("INSERT INTO opening_hours (tenant_id, branch_id, weekday, opens, closes) VALUES ($1,$2,$3,'08:00','22:00')", [solo, soloBranch, d]);
    }
    const soloMember = await id("INSERT INTO membership (tenant_id, user_id, role) VALUES ($1,$2,'owner') RETURNING id", [solo, u.idris]);
    const soloStaff = await id(
      "INSERT INTO staff (tenant_id, membership_id, user_id, branch_id, display_name, commission_bps) VALUES ($1,$2,$3,$4,'Idris',10000) RETURNING id",
      [solo, soloMember, u.idris, soloBranch],
    );
    for (let d = 1; d <= 7; d++) {
      await q("INSERT INTO shift (tenant_id, staff_id, weekday, starts, ends) VALUES ($1,$2,$3,'08:00','22:00')", [solo, soloStaff, d]);
    }
    const soloCut = await id(`INSERT INTO service (tenant_id, name, kind, duration_min, buffer_min, price_minor) VALUES ($1,'Signature cut','main',40,5,6500) RETURNING id`, [solo]);
    await q("INSERT INTO staff_service (tenant_id, staff_id, service_id) VALUES ($1,$2,$3)", [solo, soloStaff, soloCut]);

    // ---------------------------------------------------------------- sample history
    if (opts.history !== false) {
      await useTenant(t);
      const now = DateTime.fromJSDate(opts.now ?? new Date(), { zone: DEMO.zone });
      const customers = [
        await id("INSERT INTO customer (tenant_id, user_id, name, phone) VALUES ($1,$2,'Sam Reyes',$3) RETURNING id", [t, u.sam, P.sam]),
        await id("INSERT INTO customer (tenant_id, user_id, name, phone) VALUES ($1,$2,'Lena Park',$3) RETURNING id", [t, u.lena, P.lena]),
        await id("INSERT INTO customer (tenant_id, name) VALUES ($1,'Omar K.') RETURNING id", [t]),
        await id("INSERT INTO customer (tenant_id, name) VALUES ($1,'Dev P.') RETURNING id", [t]),
      ];
      const methods = ["card", "cash", "card", "transfer"];
      let n = 0;
      // Tests use one week. The demo salon gets twelve, so reports, growth and "who is due" have something to say.
      for (let back = (opts.weeks ?? 1) * 7; back >= 1; back--) {
        const day = now.minus({ days: back }).startOf("day");
        if (day.weekday === 7) continue;
        for (const s of team) {
          if (!(s.days as readonly number[]).includes(day.weekday)) continue;
          const [h] = s.from.split(":").map(Number) as [number];
          for (const offset of [0, 1.5, 3, 4.5]) {
            n++;
            const start = day.set({ hour: h, minute: 0 }).plus({ minutes: offset * 60 });
            const svc = n % 3 === 0 ? services.cutBeard : services.cut;
            const price = svc === services.cutBeard ? 5500 : s.key === "idris" ? 4500 : 3800;
            const dur = svc === services.cutBeard ? 45 : 30;
            const end = start.plus({ minutes: dur });
            const cust = customers[n % customers.length]!;
            const status = n % 17 === 0 ? "no_show" : "completed";
            const appt = await id(
              `INSERT INTO appointment (tenant_id, branch_id, staff_id, staff_user_id, customer_id, period, service_start, service_end, status, source,
                 services_minor, total_minor, currency, policy_snapshot)
               VALUES ($1,$2,$3,$4,$5, tstzrange($6,$7,'[)'), $6, $8, $9, $10, $11, $11, 'USD', '{}') RETURNING id`,
              [t, branch, staff[s.key], u[s.key], cust, start.toJSDate(), end.plus({ minutes: 5 }).toJSDate(), end.toJSDate(), status,
                n % 4 === 0 ? "walk_in" : "app", price],
            );
            await q("INSERT INTO appointment_item (tenant_id, appointment_id, service_id, name, price_minor, duration_min) VALUES ($1,$2,$3,$4,$5,$6)", [
              t, appt, svc, svc === services.cutBeard ? "Cut + beard" : "Cut", price, dur,
            ]);
            if (status === "completed") {
              const tip = (n % 5) * 200;
              const barber = Math.round(price * 0.6) + tip;
              await q(
                `INSERT INTO payment (tenant_id, appointment_id, amount_minor, tip_minor, method, collected_by, salon_minor, barber_minor, received_at)
                 VALUES ($1,$2,$3,$4,$5,'salon',$6,$7,$8)`,
                [t, appt, price, tip, methods[n % 4], price + tip - barber, barber, end.toJSDate()],
              );
              await q(
                "INSERT INTO tender (tenant_id, appointment_id, method, amount_minor, collected_by, business_date, at) VALUES ($1,$2,$3,$4,'salon',$5,$6)",
                [t, appt, methods[n % 4], price + tip, day.toISODate(), end.toJSDate()],
              );
              await q("INSERT INTO ledger_entry (tenant_id, staff_id, appointment_id, direction, amount_minor, settled_at) VALUES ($1,$2,$3,'salon_owes_barber',$4, now())", [
                t, staff[s.key], appt, barber,
              ]);
              if (n % 2 === 0) {
                await q(
                  `INSERT INTO review (tenant_id, appointment_id, staff_id, customer_id, rating_cut, rating_beard, rating_service, comment)
                   VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
                  [t, appt, staff[s.key], cust, 4 + (n % 2), svc === services.cutBeard ? 4 + ((n + 1) % 2) : null, 5 - (n % 7 === 0 ? 1 : 0), n % 6 === 0 ? "Clean fade, on time." : ""],
                );
              }
            }
          }
        }
      }
    }
    // ---------------------------------------------------------------- the rest of the shop
    await useTenant(t);
    for (const [name, price, stock, reorder] of [["Matte clay, 100 ml", 1800, 9, 6], ["Beard oil, 30 ml", 1600, 3, 6], ["Sea salt spray", 1500, 14, 6], ["Neck strips, roll", null, 2, 4]] as const) {
      await q("INSERT INTO product (tenant_id, name, price_minor, stock, reorder_at) VALUES ($1,$2,$3,$4,$5)", [t, name, price, stock, reorder]);
    }
    await q("INSERT INTO pack (tenant_id, name, service_id, visits, price_minor, sort) VALUES ($1,'Pack of five cuts',$2,5,17000,0), ($1,'Ten cuts',$2,10,32000,1)", [t, services.cut]);
    await q("UPDATE tenant SET cash_float_minor = 10000 WHERE id = $1", [t]);
    if (opts.history !== false) {
      const sam = (await q("SELECT id FROM customer WHERE user_id = $1", [u.sam]))[0]!.id;
      const last = (await q("SELECT id, staff_id, service_end FROM appointment WHERE customer_id = $1 AND status = 'completed' ORDER BY service_start DESC LIMIT 1", [sam]))[0]!;
      await q(
        `INSERT INTO cut_record (tenant_id, customer_id, appointment_id, staff_id, title, neck_tmm, sides_from_tmm, sides_to_tmm, top_tmm, beard_tmm, note, created_at)
         VALUES ($1,$2,$3,$4,'Low fade, long top',0,30,100,500,90,'Scissors on top. Parting on the left.',$5)`,
        [t, sam, last.id, last.staff_id, last.service_end],
      );
      await q("UPDATE customer SET skin_note = 'Sensitive neck. No alcohol aftershave.' WHERE id = $1", [sam]);
    }

    if (opts.life) {
      const now = DateTime.fromJSDate(opts.now ?? new Date(), { zone: DEMO.zone });
      await addLife({ c, tenantId: t, branch, zone: DEMO.zone, now, users: u, staff, services: services as never, team, everyDay: EVERY_DAY });
    }

    // The person who runs Closeout itself: sees every salon, never their money.
    await q("INSERT INTO app_user (phone, name, is_platform_owner) VALUES ($1, 'Platform owner', true) ON CONFLICT (phone) DO UPDATE SET is_platform_owner = true", [DEMO.phones.platform]);

    await c.query("COMMIT");
    return { skipped: false, tenantId: t, soloId: solo, staff, services, users: u };
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    await c.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  // SEED_QUIET=1 gives an empty today, which scripted runs need. Otherwise the shop is alive.
  seed(undefined, process.env.SEED_QUIET === "1" ? { weeks: 12 } : { history: false, life: true }).then(
    (r) => {
      console.log(r.skipped ? "Demo data already present" : "Seeded Halden Barber Co. and Idris Cuts");
      process.exit(0);
    },
    (e) => {
      console.error(e);
      process.exit(1);
    },
  );
}
