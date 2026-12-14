import { afterAll, describe, expect, it } from "vitest";
import { withTx } from "../src/db.js";
import { owner, pool } from "./helpers.js";

afterAll(async () => {
  await pool.end();
  await owner.end();
});

async function tenantId(slug: string) {
  return (await owner.query("SELECT id FROM tenant WHERE slug = $1", [slug])).rows[0].id as string;
}

describe("row level security", () => {
  it("the API role is not the owner and cannot bypass row level security", async () => {
    const r = await pool.query("SELECT rolbypassrls, rolsuper FROM pg_roles WHERE rolname = current_user");
    expect(r.rows[0]).toEqual({ rolbypassrls: false, rolsuper: false });
  });

  it("sees nothing without a tenant set", async () => {
    for (const table of ["appointment", "customer", "payment", "review", "staff", "policy", "audit_log"]) {
      const r = await withTx(pool, { tenantId: null, userId: null }, (db) => db.query(`SELECT count(*)::int AS n FROM ${table}`));
      expect(r.rows[0].n, table).toBe(0);
    }
  });

  it("sees only its own tenant's rows", async () => {
    const halden = await tenantId("halden");
    const solo = await tenantId("idris-cuts");
    const total = (await owner.query("SELECT count(*)::int AS n FROM customer")).rows[0].n;
    const a = await withTx(pool, { tenantId: halden, userId: null }, (db) => db.query("SELECT DISTINCT tenant_id FROM customer"));
    expect(a.rows.map((r) => r.tenant_id)).toEqual([halden]);
    const b = await withTx(pool, { tenantId: solo, userId: null }, (db) => db.query("SELECT count(*)::int AS n FROM customer"));
    expect(b.rows[0].n).toBeLessThan(total);
    const c = await withTx(pool, { tenantId: solo, userId: null }, (db) =>
      db.query("SELECT count(*)::int AS n FROM appointment WHERE tenant_id = $1", [halden]),
    );
    expect(c.rows[0].n).toBe(0);
  });

  it("cannot write rows into another tenant", async () => {
    const halden = await tenantId("halden");
    const solo = await tenantId("idris-cuts");
    await expect(
      withTx(pool, { tenantId: solo, userId: null }, (db) => db.query("INSERT INTO customer (tenant_id, name) VALUES ($1, 'Sneaky')", [halden])),
    ).rejects.toThrow(/row-level security/);
    const upd = await withTx(pool, { tenantId: solo, userId: null }, (db) => db.query("UPDATE customer SET name = 'X' WHERE tenant_id = $1", [halden]));
    expect(upd.rowCount).toBe(0);
  });

  it("does not leak the tenant setting between pooled connections", async () => {
    const halden = await tenantId("halden");
    await withTx(pool, { tenantId: halden, userId: null }, async () => {});
    const after = await pool.query("SELECT current_setting('app.tenant_id', true) AS t");
    expect(after.rows[0].t ?? "").toBe("");
  });
});
