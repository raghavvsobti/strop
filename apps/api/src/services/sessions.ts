import { createHash, randomBytes } from "node:crypto";
import type { Session } from "@strop/domain";
import { jwtVerify, SignJWT } from "jose";
import type pg from "pg";
import { config } from "../config.js";
import { type Db, many, one, withTx } from "../db.js";
import { notFound, unauthorized } from "../errors.js";

const secret = new TextEncoder().encode(config.jwtSecret);
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const NOBODY = { tenantId: null, userId: null };

export interface Caller {
  userId: string;
  /** Null for a token made before sessions had names. */
  sessionId: string | null;
}

export async function readAccessToken(token: string): Promise<Caller | null> {
  const { payload } = await jwtVerify(token, secret, { algorithms: ["HS256"] });
  return payload.sub ? { userId: payload.sub, sessionId: typeof payload.sid === "string" ? payload.sid : null } : null;
}

/** Sign-in, refresh, sign-out and delete of one person take turns, so no new token slips past a sign-out. */
export async function lockUser(db: Db, userId: string): Promise<void> {
  await db.query("SELECT 1 FROM app_user WHERE id = $1 FOR NO KEY UPDATE", [userId]);
}

/** Tokens for a new session, or the next pair of a session that goes on. */
export async function issueTokens(db: Db, userId: string, session: { id?: string; device?: string; signedInAt?: Date } = {}) {
  const refreshToken = randomBytes(32).toString("base64url");
  const row = (await one<{ session_id: string }>(
    db,
    `INSERT INTO refresh_token (user_id, token_hash, expires_at, session_id, device, created_at)
     VALUES ($1, $2, now() + make_interval(days => $3), coalesce($4, gen_random_uuid()), $5, coalesce($6, now())) RETURNING session_id`,
    [userId, sha256(refreshToken), config.refreshTokenDays, session.id ?? null, session.device ?? "", session.signedInAt ?? null],
  ))!;
  const accessToken = await new SignJWT({ sid: row.session_id })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${config.accessTokenMinutes}m`)
    .sign(secret);
  return { accessToken, refreshToken };
}

/** Swap a refresh token for the next one. A token used twice may be stolen: that session ends. */
export async function refresh(pool: pg.Pool, token: string) {
  const hash = sha256(token);
  const next = await withTx(pool, NOBODY, async (db) => {
    const owner = await one<{ user_id: string }>(db, "SELECT user_id FROM refresh_token WHERE token_hash = $1", [hash]);
    if (!owner) return null;
    await lockUser(db, owner.user_id);
    const row = (await one<{ id: string; session_id: string; device: string; created_at: Date; used: boolean; live: boolean }>(
      db,
      `SELECT r.id, r.session_id, r.device, r.created_at, r.revoked_at IS NOT NULL AS used,
              r.expires_at > now() AND u.deleted_at IS NULL AS live
         FROM refresh_token r JOIN app_user u ON u.id = r.user_id WHERE r.token_hash = $1`,
      [hash],
    ))!;
    if (row.used) {
      await revoke(db, owner.user_id, row.session_id);
      return null;
    }
    if (!row.live) return null;
    await db.query("UPDATE refresh_token SET revoked_at = now() WHERE id = $1", [row.id]);
    return issueTokens(db, owner.user_id, { id: row.session_id, device: row.device, signedInAt: row.created_at });
  });
  // Thrown after the commit, so ending a reused session is kept.
  if (!next) throw unauthorized("Sign in again");
  return next;
}

/** End one session, or all of them. */
export async function revoke(db: Db, userId: string, sessionId?: string): Promise<number> {
  const r = await db.query(
    "UPDATE refresh_token SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL AND ($2::uuid IS NULL OR session_id = $2)",
    [userId, sessionId ?? null],
  );
  return r.rowCount ?? 0;
}

export async function listSessions(db: Db, caller: Caller): Promise<{ sessions: Session[] }> {
  const rows = await many<{ session_id: string; device: string; created_at: Date; last_seen_at: Date }>(
    db,
    `SELECT session_id, device, created_at, last_seen_at FROM refresh_token
      WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()
      ORDER BY (session_id = $2) DESC NULLS LAST, last_seen_at DESC`,
    [caller.userId, caller.sessionId],
  );
  return {
    sessions: rows.map((r) => ({
      id: r.session_id,
      device: r.device || "Unknown device",
      current: r.session_id === caller.sessionId,
      signedInAt: r.created_at.toISOString(),
      lastSeenAt: r.last_seen_at.toISOString(),
    })),
  };
}

export async function endSession(db: Db, caller: Caller, id: string) {
  await lockUser(db, caller.userId);
  if (!(await revoke(db, caller.userId, id))) throw notFound("That device is already signed out");
  return listSessions(db, caller);
}

export async function signOutEverywhere(db: Db, caller: Caller) {
  await lockUser(db, caller.userId);
  await revoke(db, caller.userId);
  return { ok: true };
}

/** Works without an access token. Says the same thing for a token nobody knows. */
export async function logout(pool: pg.Pool, token: string) {
  return withTx(pool, NOBODY, async (db) => {
    const row = await one<{ user_id: string; session_id: string }>(db, "SELECT user_id, session_id FROM refresh_token WHERE token_hash = $1", [sha256(token)]);
    if (row) {
      await lockUser(db, row.user_id);
      await revoke(db, row.user_id, row.session_id);
    }
    return { ok: true };
  });
}

/** Old codes and tokens are of no use to anyone. Run now and then. */
export async function clearOld(pool: pg.Pool): Promise<void> {
  await pool.query("DELETE FROM otp_challenge WHERE expires_at < now() - interval '1 day'");
  await pool.query("DELETE FROM refresh_token WHERE expires_at < now() - interval '7 days'");
}
