import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { jwtVerify, SignJWT } from "jose";
import type pg from "pg";
import { config } from "./config.js";
import { badRequest, unauthorized } from "./errors.js";
import { sendSms } from "./sms.js";

const secret = new TextEncoder().encode(config.jwtSecret);
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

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
  if (config.sms.provider === "twilio") await sendSms(phone, `Your Strop code is ${code}. It expires in 10 minutes.`);
  return config.exposeOtp ? { devCode: code } : {};
}

export async function verifyOtp(pool: pg.Pool, phone: string, code: string, name?: string) {
  const row = (
    await pool.query(
      `SELECT id, code_hash, attempts FROM otp_challenge
        WHERE phone = $1 AND used_at IS NULL AND expires_at > now()
        ORDER BY expires_at DESC LIMIT 1`,
      [phone],
    )
  ).rows[0] as { id: string; code_hash: string; attempts: number } | undefined;
  if (!row || row.attempts >= 5) throw unauthorized("The code has expired. Ask for a new one.");
  const ok = timingSafeEqual(Buffer.from(row.code_hash), Buffer.from(sha256(`${phone}:${code}`)));
  if (!ok) {
    await pool.query("UPDATE otp_challenge SET attempts = attempts + 1 WHERE id = $1", [row.id]);
    throw unauthorized("That code is not right");
  }
  await pool.query("UPDATE otp_challenge SET used_at = now() WHERE id = $1", [row.id]);
  const user = (
    await pool.query(
      `INSERT INTO app_user (phone, name, phone_verified_at) VALUES ($1, coalesce($2, ''), now())
       ON CONFLICT (phone) DO UPDATE SET phone_verified_at = now(),
         name = CASE WHEN app_user.name = '' THEN coalesce($2, '') ELSE app_user.name END
       RETURNING id, name, phone`,
      [phone, name ?? null],
    )
  ).rows[0] as { id: string; name: string; phone: string };
  return { user, ...(await issueTokens(pool, user.id)) };
}

export async function issueTokens(pool: pg.Pool, userId: string) {
  const accessToken = await new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${config.accessTokenMinutes}m`)
    .sign(secret);
  const refreshToken = randomBytes(32).toString("base64url");
  await pool.query(
    `INSERT INTO refresh_token (user_id, token_hash, expires_at) VALUES ($1, $2, now() + make_interval(days => $3))`,
    [userId, sha256(refreshToken), config.refreshTokenDays],
  );
  return { accessToken, refreshToken };
}

/** Rotate a refresh token. A reused token revokes every session of that user. */
export async function refresh(pool: pg.Pool, token: string) {
  const row = (
    await pool.query("SELECT id, user_id, revoked_at, expires_at FROM refresh_token WHERE token_hash = $1", [sha256(token)])
  ).rows[0] as { id: string; user_id: string; revoked_at: Date | null; expires_at: Date } | undefined;
  if (!row) throw unauthorized("Sign in again");
  if (row.revoked_at) {
    await pool.query("UPDATE refresh_token SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL", [row.user_id]);
    throw unauthorized("Sign in again");
  }
  if (row.expires_at.getTime() < Date.now()) throw unauthorized("Sign in again");
  await pool.query("UPDATE refresh_token SET revoked_at = now() WHERE id = $1", [row.id]);
  return issueTokens(pool, row.user_id);
}

export async function userFromAuthHeader(header: string | undefined): Promise<string | null> {
  if (!header) return null;
  const m = /^Bearer (.+)$/.exec(header);
  if (!m) throw unauthorized();
  try {
    const { payload } = await jwtVerify(m[1]!, secret, { algorithms: ["HS256"] });
    return payload.sub ?? null;
  } catch {
    throw unauthorized("Your session expired");
  }
}
