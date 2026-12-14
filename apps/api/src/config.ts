function required(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (!v) throw new Error(`Missing environment variable ${name}`);
  return v;
}

const env = process.env.NODE_ENV ?? "development";
const isProd = env === "production";

export const config = {
  env,
  isProd,
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: required("DATABASE_URL", isProd ? undefined : "postgres://strop_app:strop_app@localhost:5432/strop"),
  databaseOwnerUrl: process.env.DATABASE_OWNER_URL ?? "postgres://postgres@localhost:5432/strop",
  jwtSecret: required("JWT_SECRET", isProd ? undefined : "dev-only-secret-change-me-0123456789abcdef"),
  corsOrigins: (process.env.CORS_ORIGINS ?? "*").split(",").map((s) => s.trim()),
  /** Return one-time codes in the API response. Development and tests only. */
  exposeOtp: !isProd,
  holdMinutes: 5,
  accessTokenMinutes: 15,
  refreshTokenDays: 30,
};

if (isProd && config.jwtSecret.length < 32) throw new Error("JWT_SECRET must be at least 32 characters");
