import { randomUUID } from "node:crypto";
import { applyBps } from "@strop/domain";
import { DateTime } from "luxon";
import type pg from "pg";
import type { Access, Tenant } from "../context.js";
import { closeDay, daySheet } from "../services/day.js";

/**
 * Twelve weeks in the life of the demo shop: a few hundred made-up customers who come back at their own pace,
 * closed days, a day in progress, people in line, replies to reviews. Same figures every time for a given day,
 * so screenshots and demos hold still. Rows go in in bulk: this also runs over the internet.
 */
export interface LifeContext {
  c: pg.Client;
  tenantId: string;
  branch: string;
  zone: string;
  now: DateTime;
  users: Record<string, string>;
  staff: Record<string, string>;
  services: Record<"cut" | "cutBeard" | "beard" | "kids", string>;
  team: readonly { key: string; days: readonly number[]; from: string; to: string }[];
  everyDay: boolean;
}

const FIRST = "Omar Dev Marcus Jonah Luis Amir Theo Will Priya Nadia Caleb Hugo Andre Felix Noah Ravi Kofi Emeka Tariq Bruno Ivan Pete Cole Sean Yusuf Dario Miles Otto Rhys Gabe Leon Mateo Joel Nate Karim Anton Victor Elias Bilal Dean".split(" ");
const LAST = "Khan Patel Webb Ruiz Haddad Lind Tran Rao Boyd Weiss Osei Nwosu Aziz Costa Petrov Ford Quinn Demir Conti Shaw Berg Pryce Stone Fuchs Cruz Hale Voss Saleh Orlov Doyle Mercer Lowe Vance Kerr Ahn Moreau Sato Blum Ortega Finch".split(" ");
const PRAISE = ["Clean fade, on time.", "Best beard line I have had.", "He remembered what I asked for last time.", "Quick, and no small talk. Perfect.", "Good cut. Worth the wait.", "My son sat still for once.", "Exactly like the photo.", "Neck line is sharp."];
const MIXED = ["Good cut, but I waited twenty minutes.", "A bit short on the sides this time.", "Fine. The music was loud."];
const REPLY = ["Thank you. See you next time.", "Sorry about the wait. We were a chair short. Next one starts on time.", "Tell him to leave a grade more next time. He will."];

function dice(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, chance: (p: number) => next() < p, pick: <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)]! };
}

interface Person { id: string; name: string; user: string | null; phone: string | null; barber: string; beard: boolean; gap: number; due: number }

export async function addLife(x: LifeContext): Promise<void> {
  const { c, tenantId: t, zone, now } = x;
  const d = dice(20260117);
  const rows: Record<string, Record<string, unknown>[]> = {};
  const add = (table: string, row: Record<string, unknown>) => (rows[table] ??= []).push({ tenant_id: t, ...row });
  const flush = async (table: string) => {
    const all = rows[table] ?? [];
    delete rows[table];
    if (!all.length) return;
    const cols = [...new Set(all.flatMap((r) => Object.keys(r)))];
    for (let i = 0; i < all.length; i += 400) {
      // Column types come from the table itself, so nothing is spelled out twice.
      await c.query(`INSERT INTO ${table} (${cols.join(", ")}) SELECT ${cols.map((k) => `r.${k}`).join(", ")} FROM jsonb_populate_recordset(NULL::${table}, $1::jsonb) r`, [JSON.stringify(all.slice(i, i + 400))]);
    }
  };

  // ------------------------------------------------------------ people
  const team = x.team.map((s) => s.key);
  const people: Person[] = [];
  const person = (name: string, o: Partial<Person> = {}): Person => {
    const p: Person = { id: randomUUID(), name, user: null, phone: null, barber: d.pick(team), beard: d.chance(0.34), gap: 14 + Math.floor(d.next() * 5) * 7, due: Math.floor(d.next() * 40) - 5, ...o };
    people.push(p);
    return p;
  };
  const sam = person("Sam Reyes", { user: x.users.sam!, phone: "+15550100021", barber: "idris", beard: true, gap: 21, due: 5 });
  const lena = person("Lena Park", { user: x.users.lena!, phone: "+15550100022", barber: "tomas", beard: false, gap: 28, due: 9 });
  for (let i = 0; i < 330; i++) person(`${FIRST[(i * 7) % FIRST.length]} ${LAST[(i * 11 + Math.floor(i / 40)) % LAST.length]}`);
  // A dozen regulars have the app and said yes to news. Their numbers are in the range kept for fiction.
  const regulars = people.slice(2, 14);
  for (const [i, p] of regulars.entries()) {
    p.phone = `+155501001${String(i + 10).padStart(2, "0")}`;
    p.gap = 21;
    p.user = (await c.query("INSERT INTO app_user (phone, name, phone_verified_at, notify_prefs) VALUES ($1, $2, now(), $3) RETURNING id", [p.phone, p.name, JSON.stringify({ dayBefore: true, twoHours: true, late: true, rate: true, news: true })])).rows[0].id;
  }

  // These five are past their usual gap and may be texted.
  const late = new Set(regulars.slice(0, 5));

  // ------------------------------------------------------------ visits
  const start0 = now.startOf("day").minus({ days: 84 });
  const visits = new Map<string, number>();
  const lastVisit = new Map<string, { id: string; staff: string; at: DateTime; beard: boolean }>();
  let n = 0;
  const visit = (key: string, p: Person, at: DateTime, service: "cut" | "cutBeard" | "beard" | "kids", o: { walkIn?: boolean } = {}) => {
    n++;
    const [price, min, label] = { cut: [key === "idris" ? 4500 : 3800, 30, "Cut"], cutBeard: [5500, 45, "Cut + beard"], beard: [2400, 20, "Beard"], kids: [2800, 25, "Kids cut"] }[service] as [number, number, string];
    const end = at.plus({ minutes: min });
    const id = randomUUID();
    const noShow = end < now && d.chance(0.035);
    const status = noShow ? "no_show" : end <= now ? "completed" : at <= now ? "in_chair" : at <= now.plus({ minutes: 12 }) ? "checked_in" : "booked";
    const began = at.plus({ minutes: d.chance(0.8) ? Math.floor(d.next() * 4) : 6 + Math.floor(d.next() * 9) });
    add("appointment", {
      id, branch_id: x.branch, staff_id: x.staff[key], staff_user_id: x.users[key], customer_id: p.id, period: `[${at.toISO()},${end.plus({ minutes: 5 }).toISO()})`,
      service_start: at.toISO(), service_end: end.toISO(), status, source: o.walkIn ? "walk_in" : p.user || d.chance(0.8) ? "app" : "phone", place: "salon", services_minor: price, callout_fee_minor: 0, total_minor: price,
      fee_minor: 0, currency: "USD", policy_snapshot: {}, created_at: at.minus({ days: o.walkIn ? 0 : 3 }).toISO(), updated_at: at.toISO(), customer_note: "",
      confirmed_at: at < now.plus({ hours: 20 }) && !o.walkIn && d.chance(0.8) ? DateTime.min(at.minus({ hours: 3 }), now).toISO() : null,
      arrived_at: ["completed", "in_chair", "checked_in"].includes(status) ? DateTime.min(at.minus({ minutes: 4 }), now).toISO() : null,
      started_at: ["completed", "in_chair"].includes(status) ? DateTime.min(began, now).toISO() : null, late_cancel: false,
    });
    add("appointment_item", { id: randomUUID(), appointment_id: id, service_id: x.services[service], name: label, price_minor: price, duration_min: min });
    if (status === "completed") {
      visits.set(p.id, (visits.get(p.id) ?? 0) + 1);
      lastVisit.set(p.id, { id, staff: key, at, beard: service === "cutBeard" });
      const tip = d.chance(0.62) ? d.pick([300, 500, 500, 700, 800, 1000]) : 0;
      const gets = applyBps(price, 6000) + tip;
      const date = at.toISODate()!;
      const method = d.pick(["card", "card", "card", "cash", "cash"]);
      const paidAt = DateTime.min(end.plus({ minutes: 2 }), now).toISO();
      add("payment", { id: randomUUID(), appointment_id: id, amount_minor: price, tip_minor: tip, method, collected_by: "salon", salon_minor: price + tip - gets, barber_minor: gets, received_at: paidAt, discount_minor: 0, business_date: date, pack_minor: 0, pack_value_minor: 0 });
      add("tender", { id: randomUUID(), appointment_id: id, method, amount_minor: price + tip, collected_by: "salon", business_date: date, at: paidAt });
      add("ledger_entry", { id: randomUUID(), staff_id: x.staff[key], appointment_id: id, direction: "salon_owes_barber", amount_minor: gets, created_at: paidAt, settled_at: at < now.startOf("week") ? at.endOf("week").toISO() : null, reason: "visit", business_date: date });
      if (d.chance(0.38)) {
        const good = d.chance(key === "rafael" ? 0.8 : 0.93);
        const top = (p0: number) => (d.chance(p0) ? 5 : 4);
        const beardly = service === "cutBeard" || service === "beard";
        const words = d.chance(0.45) ? d.pick(good ? PRAISE.filter((w) => beardly || !w.includes("beard")) : MIXED) : "";
        const old = at < now.minus({ days: 4 });
        add("review", {
          id: randomUUID(), appointment_id: id, staff_id: x.staff[key], customer_id: p.id, rating_cut: service === "beard" ? null : good ? top(0.75) : 3, rating_beard: service === "cutBeard" || service === "beard" ? top(key === "idris" ? 0.85 : 0.6) : null,
          rating_service: good ? top(0.8) : 3, comment: words, status: "visible", reply_salon: old && (words || !good) ? (good ? REPLY[0] : d.pick(REPLY.slice(1))) : null, created_at: DateTime.min(end.plus({ hours: 2 }), now).toISO(),
        });
      }
    }
    return min + 5;
  };

  for (let day = 0; day <= 84 + 12; day++) {
    const date = start0.plus({ days: day });
    const ahead = day - 84;
    if (date.weekday === 7 && !x.everyDay) continue;
    for (const s of x.team) {
      if (!x.everyDay && !s.days.includes(date.weekday)) continue;
      const [h0, h1] = [s.from, s.to].map((v) => Number(v.split(":")[0])) as [number, number];
      let at = date.set({ hour: h0, minute: 0 });
      const end = date.set({ hour: h1, minute: 0 });
      const busy = (h: number) => (ahead > 0 ? 0.42 * Math.exp(-ahead / 4) : (h >= 16 ? 0.86 : h >= 12 && h < 14 ? 0.74 : 0.52) + (date.weekday >= 5 ? 0.1 : 0) + day / 1200) * (ahead === 0 ? 0.8 : 1);
      while (at.plus({ minutes: 50 }) <= end) {
        if (!d.chance(busy(at.hour))) {
          at = at.plus({ minutes: 30 });
          continue;
        }
        const ready = people.filter((p) => p.due <= day && !(p === sam && ahead >= -13) && !(ahead >= -24 && late.has(p)) && !(ahead > 0 && p === lena));
        const mine = ready.filter((p) => p.barber === s.key);
        const pool = mine.length && d.chance(0.86) ? mine : ready.length ? ready : people.slice(14);
        // Whoever has waited longest, more or less.
        const p = pool.sort((a, b) => a.due - b.due)[Math.floor(d.next() * Math.min(6, pool.length))]!;
        const kind = p.beard && s.key !== "x" ? "cutBeard" : d.chance(0.07) ? "kids" : d.chance(0.06) ? "beard" : "cut";
        p.due = day + p.gap + Math.floor(d.next() * 5) - 2;
        at = at.plus({ minutes: visit(s.key, p, at, kind, { walkIn: at <= now && d.chance(0.22) }) });
      }
    }
  }
  // Two people to show: one regular a little late for his cut, one with a booking tomorrow or the day after.
  const samLast = lastVisit.get(sam.id);

  for (const p of people) add("customer", { id: p.id, user_id: p.user, name: p.name, phone: p.phone, no_show_count: 0, created_at: start0.toISO(), skin_note: p === sam ? "Sensitive neck. No alcohol aftershave." : "", preferences: p === sam ? "Likes it quiet." : "" });
  for (const table of ["customer", "appointment", "appointment_item", "payment", "tender", "ledger_entry", "review"]) await flush(table);
  await c.query("UPDATE customer SET no_show_count = k.n FROM (SELECT customer_id, count(*)::int AS n FROM appointment WHERE tenant_id = $1 AND status = 'no_show' GROUP BY 1) k WHERE customer.id = k.customer_id", [t]);

  // ------------------------------------------------------------ cuts on file
  const cut = (p: Person, title: string, mm: number[], note: string) => {
    const v = lastVisit.get(p.id);
    if (v) add("cut_record", { id: randomUUID(), customer_id: p.id, appointment_id: v.id, staff_id: x.staff[v.staff], title, neck_tmm: mm[0], sides_from_tmm: mm[1], sides_to_tmm: mm[2], top_tmm: mm[3], beard_tmm: v.beard ? 90 : null, note, created_at: v.at.plus({ minutes: 50 }).toISO() });
  };
  if (samLast) cut(sam, "Low fade, long top", [0, 30, 100, 500], "Scissors on top. Parting on the left.");
  cut(lena, "Soft crop", [30, 60, 130, 700], "Keep the fringe.");
  for (const p of people.slice(14, 120)) if (d.chance(0.6)) cut(p, d.pick(["Skin fade", "Mid fade", "Taper", "Buzz", "Scissor cut"]), d.pick([[0, 5, 60, 350], [0, 15, 90, 400], [30, 60, 120, 600], [30, 30, 30, 30], [60, 120, 200, 800]]), "");
  await flush("cut_record");

  // ------------------------------------------------------------ closing every finished day
  const tenant: Tenant = { id: t, kind: "salon", name: "Halden Barber Co.", slug: "halden", currency: "USD", theme: {}, slotRules: {} as Tenant["slotRules"], cashFloatMinor: 10000, tax: { label: "", bps: 0, number: "" }, queueOpen: true, limits: {} as Tenant["limits"] };
  const owner: Access = { userId: x.users.owner!, role: "owner", grants: {}, staffId: null };
  const db = c as unknown as Parameters<typeof closeDay>[0];
  await c.query("SELECT set_config('app.user_id', $1, true)", [owner.userId]);
  for (let day = 0; day < 84; day++) {
    const date = start0.plus({ days: day });
    if (date.weekday === 7 && !x.everyDay) continue;
    const iso = date.toISODate()!;
    const expected = (await daySheet(db, tenant, owner, iso)).expectedCashMinor;
    const off = d.chance(0.12) ? d.pick([-500, -200, -100, 200, 500]) : 0;
    await closeDay(db, tenant, owner, { date: iso, floatMinor: 10000, countedMinor: expected + off, note: off < 0 ? "Wrong change at the desk." : off > 0 ? "A tip left in the drawer." : "" });
    await c.query("UPDATE day_close SET closed_at = $2 WHERE tenant_id = $1 AND date = $3", [t, date.set({ hour: 19, minute: 20 + Math.floor(d.next() * 25) }).toISO(), iso]);
  }

  // ------------------------------------------------------------ the line, when the shop is open
  if (now.hour >= 11 && now.hour < 18 && (now.weekday !== 7 || x.everyDay)) {
    const inShop = new Set((await c.query("SELECT customer_id FROM appointment WHERE tenant_id = $1 AND service_start::date BETWEEN $2::date - 1 AND $2::date + 2", [t, now.toISODate()])).rows.map((r) => r.customer_id));
    const waiting = people.slice(20).filter((p) => !inShop.has(p.id)).slice(0, 3);
    waiting.forEach((p, i) =>
      add("queue_entry", { id: randomUUID(), customer_id: p.id, name: p.name.split(" ")[0], service_ids: [i === 1 ? x.services.cutBeard : x.services.cut], staff_id: i === 2 ? x.staff.idris : null, position: i + 1, status: i === 0 ? "arrived" : "waiting", joined_at: now.minus({ minutes: 26 - i * 9 }).toISO(), arrived_at: i === 0 ? now.minus({ minutes: 11 }).toISO() : null }));
    await flush("queue_entry");
  }
}
