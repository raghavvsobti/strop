import { config, smsReady } from "./config.js";
import { AppError } from "./errors.js";

type Fetch = typeof fetch;

/**
 * Send a text message with Twilio. Without a full Twilio setup nothing goes out; development logs the text.
 * Throws sms_busy when Twilio surely did not take it and a later try may work, sms_failed for everything else.
 */
export async function sendSms(to: string, body: string, opts: { fetchImpl?: Fetch; sms?: typeof config.sms } = {}): Promise<void> {
  const sms = opts.sms ?? config.sms;
  if (!smsReady({ ...config, sms })) {
    if (!config.isProd) console.log(`[sms to ${to}] ${body}`);
    return;
  }
  const form = new URLSearchParams({ To: to, Body: body });
  if (sms.twilioFrom.startsWith("MG")) form.set("MessagingServiceSid", sms.twilioFrom);
  else form.set("From", sms.twilioFrom);
  const auth = Buffer.from(`${sms.twilioAccountSid}:${sms.twilioAuthToken}`).toString("base64");
  const res = await (opts.fetchImpl ?? fetch)(
    `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sms.twilioAccountSid)}/Messages.json`,
    {
      method: "POST",
      headers: { authorization: `Basic ${auth}`, "content-type": "application/x-www-form-urlencoded" },
      body: form,
      signal: AbortSignal.timeout(10_000),
    },
  ).catch(() => null);
  if (res && (res.status === 429 || res.status === 503)) {
    throw new AppError(502, "sms_busy", "We couldn't send the text right now. Try again in a minute.");
  }
  if (!res?.ok) {
    throw new AppError(502, "sms_failed", "We couldn't send the text. Check the number and try again.");
  }
}
