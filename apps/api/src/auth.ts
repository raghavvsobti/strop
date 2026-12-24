import { randomInt, timingSafeEqual } from "node:crypto";
import type pg from "pg";
import { config, smsReady } from "./config.js";
import { one, withTx } from "./db.js";
import { badRequest, unauthorized } from "./errors.js";
import { UNDO_DAYS, restoreAccount } from "./services/account.js";
import { type Caller, issueTokens, lockUser, readAccessToken, sha256 } from "./services/sessions.js";
import { sendSms } from "./sms.js";

export { refresh } from "./services/sessions.js";

export const PHONE = /^\+[1-9][0-9]{6,14}$/;

export async function startOtp(pool: pg.Pool, phone: string): Promise<{ devCode?: string }> {
  if (!PHONE.test(phone)) throw badRequest("invalid_phone", "Enter the phone number in international format, like +15551234567");
  const recent = await pool.query(
    "SELECT count(*)::int AS n FROM otp_challenge WHERE phone = $1 AND expires_at > now() - interval '10 minutes'",
    [phone],
  );
  if ((recent.rows[0]?.n ?? 0) >= 5) throw badRequest("too_many_codes", "Too many codes requested. Try again in 10 minutes.");
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await pool.query(
    "INSERT INTO otp_challenge (phone, code_hash, expires_at) VALUES ($1, $2, now() + interval '10 minutes')",
    [phone, sha256(`${phone}:${code}`)],
  );
  if (smsReady()) await sendSms(phone, `Your Closeout code is ${code}. It expires in 10 minutes.`);
  return config.exposeOtp ? { devCode: code } : {};
}

export async function verifyOtp(pool: pg.Pool, phone: string, code: string, name?: string, device?: string) {
  const row = (
    await pool.query(
      `SELECT id, code_hash FROM otp_challenge
        WHERE phone = $1 AND used_at IS NULL AND expires_at > now()
        ORDER BY expires_at DESC LIMIT 1`,
      [phone],
    )
  ).rows[0] as { id: string; code_hash: string } | undefined;
  // Count the try before looking at the code, so many guesses at once cannot pass the limit.
  const counted = row && (await pool.query("UPDATE otp_challenge SET attempts = attempts + 1 WHERE id = $1 AND attempts < 5", [row.id])).rowCount;
  if (!row || !counted) throw unauthorized("The code has expired. Ask for a new one.");
  if (!timingSafeEqual(Buffer.from(row.code_hash), Buffer.from(sha256(`${phone}:${code}`)))) throw unauthorized("That code is not right");
  const used = await pool.query("UPDATE otp_challenge SET used_at = now() WHERE id = $1 AND used_at IS NULL", [row.id]);
  if (!used.rowCount) throw unauthorized("The code has expired. Ask for a new one.");

  return withTx(pool, { tenantId: null, userId: null }, async (db) => {
    const old = await one<{ id: string; deleted: boolean; over: boolean }>(
      db,
      `SELECT id, deleted_at IS NOT NULL AS deleted, coalesce(deleted_at < now() - make_interval(days => $2), false) AS over
         FROM app_user WHERE phone = $1 FOR NO KEY UPDATE`,
      [phone, UNDO_DAYS],
    );
    // Deleted too long ago to undo: the number starts a new account. The old one is erased by the cleanup.
    if (old?.over) await db.query("UPDATE app_user SET phone = NULL, email = NULL WHERE id = $1", [old.id]);
    else if (old?.deleted) await restoreAccount(db, old.id);
    const user = (await one<{ id: string; name: string; phone: string }>(
      db,
      `INSERT INTO app_user (phone, name, phone_verified_at) VALUES ($1, coalesce($2, ''), now())
       ON CONFLICT (phone) DO UPDATE SET phone_verified_at = now(),
         name = CASE WHEN app_user.name = '' THEN coalesce($2, '') ELSE app_user.name END
       RETURNING id, name, phone`,
      [phone, name?.trim() ?? null],
    ))!;
    await lockUser(db, user.id);
    return { user, ...(await issueTokens(db, user.id, { device: device?.trim() })) };
  });
}

/** Who is calling and from which session. Null when no token was sent. */
export async function callerFromAuthHeader(header: string | undefined): Promise<Caller | null> {
  if (!header) return null;
  const m = /^Bearer (.+)$/.exec(header);
  if (!m) throw unauthorized();
  try {
    return await readAccessToken(m[1]!);
  } catch {
    throw unauthorized("Your session expired");
  }
}

export async function userFromAuthHeader(header: string | undefined): Promise<string | null> {
  return (await callerFromAuthHeader(header))?.userId ?? null;
}
