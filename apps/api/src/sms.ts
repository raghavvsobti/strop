import { config } from "./config.js";
import { AppError } from "./errors.js";

type Fetch = typeof fetch;

/** Send a text message. Twilio in production; development only logs. */
export async function sendSms(to: string, body: string, opts: { fetchImpl?: Fetch; sms?: typeof config.sms } = {}): Promise<void> {
  const sms = opts.sms ?? config.sms;
  if (sms.provider !== "twilio") {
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
  if (!res || !res.ok) {
    throw new AppError(502, "sms_failed", "We couldn't send the text. Check the number and try again.");
  }
}
