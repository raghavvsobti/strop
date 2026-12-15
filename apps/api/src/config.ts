const env = process.env.NODE_ENV ?? "development";
const isProd = env === "production";

function required(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (!v) throw new Error(`Missing environment variable ${name}. See DEPLOY.md.`);
  return v;
}

const smsProvider = (process.env.SMS_PROVIDER ?? (isProd ? "" : "log")) as "twilio" | "log" | "";

export const config = {
  env,
  isProd,
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: required("DATABASE_URL", isProd ? undefined : "postgres://strop_app:strop_app@localhost:5432/strop"),
  databaseOwnerUrl: process.env.DATABASE_OWNER_URL ?? "postgres://postgres@localhost:5432/strop",
  jwtSecret: required("JWT_SECRET", isProd ? undefined : "dev-only-secret-change-me-0123456789abcdef"),
  corsOrigins: (process.env.CORS_ORIGINS ?? (isProd ? "" : "*"))
    .split(",")
    .map((s) => s.trim().replace(/\/$/, ""))
    .filter(Boolean),
  sms: {
    provider: smsProvider,
    twilioAccountSid: process.env.TWILIO_ACCOUNT_SID ?? "",
    twilioAuthToken: process.env.TWILIO_AUTH_TOKEN ?? "",
    /** A Twilio phone number in +E.164 form, or a Messaging Service SID starting with MG. */
    twilioFrom: process.env.TWILIO_FROM ?? "",
  },
  /**
   * Show sign-in codes in the API response instead of texting them.
   * Always on in development and tests. In production only for a private test, never with real customers.
   */
  exposeOtp: !isProd || process.env.OTP_ECHO === "true",
  version: process.env.RENDER_GIT_COMMIT ?? process.env.GIT_COMMIT ?? "dev",
  holdMinutes: 5,
  accessTokenMinutes: 15,
  refreshTokenDays: 30,
};

/** Refuse to start in production with settings that would break sign-in or leak data. */
/** Texts go out only when Twilio is fully set up. */
export const smsReady = (c = config) =>
  c.sms.provider === "twilio" && !!c.sms.twilioAccountSid && !!c.sms.twilioAuthToken && !!c.sms.twilioFrom;

export function checkProductionConfig(c = config): string[] {
  const problems: string[] = [];
  if (!c.isProd) return problems;
  if (c.jwtSecret.length < 32) problems.push("JWT_SECRET must be at least 32 characters");
  if (c.corsOrigins.length === 0) problems.push("CORS_ORIGINS must list your website addresses, comma separated");
  if (c.corsOrigins.includes("*")) problems.push("CORS_ORIGINS cannot be * in production");
  const twilioReady = c.sms.provider === "twilio" && !!c.sms.twilioAccountSid && !!c.sms.twilioAuthToken && !!c.sms.twilioFrom;
  if (!twilioReady && !c.exposeOtp) {
    problems.push(
      c.sms.provider === "twilio"
        ? "SMS_PROVIDER is twilio, so TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM are all needed (or OTP_ECHO=true for a private test)"
        : "Set SMS_PROVIDER=twilio with Twilio keys, or OTP_ECHO=true for a private test. Without one, nobody can sign in.",
    );
  }
  if (/^postgres(ql)?:\/\/(postgres|neondb_owner)[:@]/.test(c.databaseUrl)) {
    problems.push("DATABASE_URL must use the strop_app login, not the database owner");
  }
  return problems;
}
