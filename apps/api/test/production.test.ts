import { readFile } from "node:fs/promises";
import pg from "pg";
import { afterAll, describe, expect, it, vi } from "vitest";
import { checkProductionConfig, config } from "../src/config.js";
import { createSalon } from "../src/scripts/create-salon.js";
import { sendSms } from "../src/sms.js";
import { admin, app, call, login, nextWeekday, pool } from "./helpers.js";

afterAll(async () => {
  await app.close();
  await pool.end();
  await admin.end();
});

describe("production settings", () => {
  const prod = (over: Partial<typeof config> & { sms?: Partial<typeof config.sms> } = {}) =>
    checkProductionConfig({
      ...config,
      isProd: true,
      exposeOtp: false,
      jwtSecret: "x".repeat(40),
      corsOrigins: ["https://app.example.com"],
      databaseUrl: "postgres://strop_app:pw@host/db",
      ...over,
      sms: { ...config.sms, provider: "twilio", twilioAccountSid: "AC1", twilioAuthToken: "t", twilioFrom: "+15550000000", ...over.sms },
    });

  it("accepts a complete setup", () => expect(prod()).toEqual([]));
  it("refuses a short secret, open CORS, the owner login and missing SMS", () => {
    expect(prod({ jwtSecret: "short" })).toContainEqual(expect.stringMatching(/JWT_SECRET/));
    expect(prod({ corsOrigins: ["*"] })).toContainEqual(expect.stringMatching(/CORS_ORIGINS cannot be \*/));
    expect(prod({ corsOrigins: [] })).toContainEqual(expect.stringMatching(/CORS_ORIGINS must list/));
    expect(prod({ databaseUrl: "postgresql://neondb_owner:pw@host/db" })).toContainEqual(expect.stringMatching(/strop_app/));
    expect(prod({ sms: { provider: "", twilioAccountSid: "", twilioAuthToken: "", twilioFrom: "" } })).toContainEqual(expect.stringMatching(/nobody can sign in/));
    expect(prod({ sms: { provider: "twilio", twilioAuthToken: "" } })).toContainEqual(expect.stringMatching(/TWILIO/));
  });
  it("allows code echo without SMS only when asked", () => {
    expect(prod({ exposeOtp: true, sms: { provider: "", twilioAccountSid: "", twilioAuthToken: "", twilioFrom: "" } })).toEqual([]);
    // Render sets SMS_PROVIDER=twilio; test mode must still start with the Twilio boxes empty.
    expect(prod({ exposeOtp: true, sms: { provider: "twilio", twilioAccountSid: "", twilioAuthToken: "", twilioFrom: "" } })).toEqual([]);
  });
});

describe("text messages", () => {
  const sms = { provider: "twilio" as const, twilioAccountSid: "AC123", twilioAuthToken: "secret", twilioFrom: "+15550000000" };
  it("calls Twilio with the number, sender and basic auth", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 201 }));
    await sendSms("+15550100021", "Your code is 123456", { fetchImpl: fetchImpl as unknown as typeof fetch, sms });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.twilio.com/2010-04-01/Accounts/AC123/Messages.json");
    expect((init.headers as Record<string, string>).authorization).toBe(`Basic ${Buffer.from("AC123:secret").toString("base64")}`);
    const body = new URLSearchParams(init.body as URLSearchParams);
    expect(body.get("To")).toBe("+15550100021");
    expect(body.get("From")).toBe("+15550000000");
  });
  it("uses a Messaging Service when the sender starts with MG", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 201 }));
    await sendSms("+15550100021", "hi", { fetchImpl: fetchImpl as unknown as typeof fetch, sms: { ...sms, twilioFrom: "MG999" } });
    const body = new URLSearchParams((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body as URLSearchParams);
    expect(body.get("MessagingServiceSid")).toBe("MG999");
  });
  it("turns a Twilio failure into a clear error", async () => {
    const fetchImpl = vi.fn(async () => new Response("bad", { status: 400 }));
    await expect(sendSms("+15550100021", "hi", { fetchImpl: fetchImpl as unknown as typeof fetch, sms })).rejects.toMatchObject({ code: "sms_failed", status: 502 });
  });
});

describe("health", () => {
  it("reports the database and the running version", async () => {
    const r = await call("GET", "/health");
    expect(r.body).toEqual({ ok: true, version: config.version });
  });
});

describe("database roles", () => {
  it("the owner login is not a superuser and is bound by row level security too", async () => {
    const owner = new pg.Client({ connectionString: process.env.DATABASE_OWNER_URL });
    await owner.connect();
    const role = await owner.query("SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user");
    expect(role.rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
    const seen = await owner.query("SELECT count(*)::int AS n FROM appointment");
    expect(seen.rows[0].n).toBe(0);
    await owner.end();
  });

  it("cross-account helpers run as a role that cannot log in", async () => {
    const r = await admin.query(
      `SELECT p.proname, r.rolname, r.rolcanlogin FROM pg_proc p JOIN pg_roles r ON r.oid = p.proowner
        WHERE p.proname IN ('person_busy','expire_stale','membership_lookup') ORDER BY 1`,
    );
    expect(r.rows).toEqual([
      { proname: "expire_stale", rolname: "strop_definer", rolcanlogin: false },
      { proname: "membership_lookup", rolname: "strop_definer", rolcanlogin: false },
      { proname: "person_busy", rolname: "strop_definer", rolcanlogin: false },
    ]);
  });
});

describe("create a salon from a file", () => {
  it("sets up the example salon so a customer can book it", async () => {
    const example = JSON.parse(await readFile(new URL("../../../salons/example-salon.json", import.meta.url), "utf8"));
    const made = await createSalon(example, process.env.DATABASE_OWNER_URL);
    expect(made.slug).toBe("example");
    await expect(createSalon(example, process.env.DATABASE_OWNER_URL)).rejects.toThrow(/already used/);

    const profile = await call("GET", "/v1/salons/example");
    expect(profile.body).toMatchObject({ name: "Example Barbers", currency: "AED", branch: { timezone: "Asia/Dubai" } });
    const services = await call("GET", "/v1/salons/example/services");
    const cut = services.body.services.find((s: any) => s.name === "Cut");
    expect(cut.priceMinor).toBe(6000);

    const date = (() => {
      const d = nextWeekday(2);
      return d;
    })();
    const slots = await call("GET", `/v1/salons/example/availability?date=${date}&serviceIds=${cut.id}`);
    const ali = slots.body.options.find((o: any) => o.staffName === "Ali");
    expect(ali.slots.length).toBeGreaterThan(10);

    const home = await call("GET", `/v1/salons/example/availability?date=${date}&serviceIds=${cut.id}&place=home&lat=25.21&lng=55.27`);
    expect(home.body.options.map((o: any) => o.staffName)).toEqual(["Ali"]);
    expect(home.body.options[0].quote.calloutFeeMinor).toBe(5000);

    const owner = await login("+971500000001");
    const me = await call("GET", "/v1/me", owner);
    expect(me.body.memberships).toContainEqual(expect.objectContaining({ slug: "example", role: "owner" }));
  });

  it("explains mistakes in the file", async () => {
    await expect(createSalon({ name: "X", slug: "Bad Slug" })).rejects.toThrow();
    const bad = JSON.parse(await readFile(new URL("../../../salons/example-salon.json", import.meta.url), "utf8"));
    bad.slug = "bad-services";
    bad.barbers[1].services = ["Haircut that does not exist"];
    await expect(createSalon(bad, process.env.DATABASE_OWNER_URL)).rejects.toThrow(/does not exist/);
    const gone = await admin.query("SELECT 1 FROM tenant WHERE slug = 'bad-services'");
    expect(gone.rowCount).toBe(0);
  });
});
