/** Countries with calling code, currency and time zones. The first zone is the default. */
export interface Country { iso: string; name: string; dial: string; currency: string; zones: string[] }
const row = (s: string): Country => {
  const [iso, name, dial, currency, zones] = s.split("|") as [string, string, string, string, string];
  return { iso, name, dial, currency, zones: zones.split(",") };
};
export const COUNTRIES: Country[] = `US|United States|1|USD|America/New_York,America/Chicago,America/Denver,America/Los_Angeles,America/Phoenix,America/Detroit,America/Anchorage,America/Boise,America/Indiana/Indianapolis,America/Kentucky/Louisville,Pacific/Honolulu
CA|Canada|1|CAD|America/Toronto,America/Vancouver,America/Edmonton,America/Winnipeg,America/Halifax,America/Regina,America/St_Johns
AE|United Arab Emirates|971|AED|Asia/Dubai
AR|Argentina|54|ARS|America/Argentina/Buenos_Aires,America/Buenos_Aires
AT|Austria|43|EUR|Europe/Vienna
AU|Australia|61|AUD|Australia/Sydney,Australia/Melbourne,Australia/Brisbane,Australia/Perth,Australia/Adelaide,Australia/Hobart,Australia/Darwin
BE|Belgium|32|EUR|Europe/Brussels
BG|Bulgaria|359|EUR|Europe/Sofia
BH|Bahrain|973|BHD|Asia/Bahrain
BR|Brazil|55|BRL|America/Sao_Paulo,America/Bahia,America/Fortaleza,America/Recife,America/Manaus
CH|Switzerland|41|CHF|Europe/Zurich
CL|Chile|56|CLP|America/Santiago
CN|China|86|CNY|Asia/Shanghai
CO|Colombia|57|COP|America/Bogota
CZ|Czechia|420|CZK|Europe/Prague
DE|Germany|49|EUR|Europe/Berlin
DK|Denmark|45|DKK|Europe/Copenhagen
DZ|Algeria|213|DZD|Africa/Algiers
EG|Egypt|20|EGP|Africa/Cairo
ES|Spain|34|EUR|Europe/Madrid,Atlantic/Canary
FI|Finland|358|EUR|Europe/Helsinki
FR|France|33|EUR|Europe/Paris
GB|United Kingdom|44|GBP|Europe/London
GH|Ghana|233|GHS|Africa/Accra
GR|Greece|30|EUR|Europe/Athens
HK|Hong Kong|852|HKD|Asia/Hong_Kong
HR|Croatia|385|EUR|Europe/Zagreb
HU|Hungary|36|HUF|Europe/Budapest
ID|Indonesia|62|IDR|Asia/Jakarta,Asia/Makassar,Asia/Jayapura
IE|Ireland|353|EUR|Europe/Dublin
IL|Israel|972|ILS|Asia/Jerusalem
IN|India|91|INR|Asia/Kolkata,Asia/Calcutta
IQ|Iraq|964|IQD|Asia/Baghdad
IT|Italy|39|EUR|Europe/Rome
JM|Jamaica|1876|JMD|America/Jamaica
JO|Jordan|962|JOD|Asia/Amman
JP|Japan|81|JPY|Asia/Tokyo
KE|Kenya|254|KES|Africa/Nairobi
KR|South Korea|82|KRW|Asia/Seoul
KW|Kuwait|965|KWD|Asia/Kuwait
LB|Lebanon|961|LBP|Asia/Beirut
LY|Libya|218|LYD|Africa/Tripoli
MA|Morocco|212|MAD|Africa/Casablanca
MX|Mexico|52|MXN|America/Mexico_City,America/Monterrey,America/Tijuana,America/Cancun
MY|Malaysia|60|MYR|Asia/Kuala_Lumpur
NG|Nigeria|234|NGN|Africa/Lagos
NL|Netherlands|31|EUR|Europe/Amsterdam
NO|Norway|47|NOK|Europe/Oslo
NZ|New Zealand|64|NZD|Pacific/Auckland
OM|Oman|968|OMR|Asia/Muscat
PE|Peru|51|PEN|America/Lima
PH|Philippines|63|PHP|Asia/Manila
PK|Pakistan|92|PKR|Asia/Karachi
PL|Poland|48|PLN|Europe/Warsaw
PS|Palestine|970|ILS|Asia/Hebron,Asia/Gaza
PT|Portugal|351|EUR|Europe/Lisbon,Atlantic/Madeira,Atlantic/Azores
QA|Qatar|974|QAR|Asia/Qatar
RO|Romania|40|RON|Europe/Bucharest
RS|Serbia|381|RSD|Europe/Belgrade
SA|Saudi Arabia|966|SAR|Asia/Riyadh
SE|Sweden|46|SEK|Europe/Stockholm
SG|Singapore|65|SGD|Asia/Singapore
SK|Slovakia|421|EUR|Europe/Bratislava
SY|Syria|963|SYP|Asia/Damascus
TH|Thailand|66|THB|Asia/Bangkok
TN|Tunisia|216|TND|Africa/Tunis
TR|Turkey|90|TRY|Europe/Istanbul
UA|Ukraine|380|UAH|Europe/Kyiv,Europe/Kiev
VN|Vietnam|84|VND|Asia/Ho_Chi_Minh,Asia/Saigon
YE|Yemen|967|YER|Asia/Aden
ZA|South Africa|27|ZAR|Africa/Johannesburg`.split("\n").map(row);

export function deviceZone(): string {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; }
}
/** The clock says where the phone is. The language setting is second best: many people keep English (US) anywhere. */
export function deviceCountry(): Country {
  const zone = deviceZone();
  const byZone = COUNTRIES.find((c) => c.zones.includes(zone));
  if (byZone) return byZone;
  let locale = "en-US";
  try { locale = globalThis.navigator?.language || Intl.DateTimeFormat().resolvedOptions().locale; } catch { /* keep */ }
  const region = /[-_]([A-Z]{2})\b/.exec(locale)?.[1];
  return COUNTRIES.find((c) => c.iso === region) ?? COUNTRIES[0]!;
}

/** "America/New_York" -> "New York" */
export const zoneName = (z: string) => z.split("/").slice(1).join(", ").replace(/_/g, " ") || z;
export function allZones(): string[] {
  try {
    const all = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone");
    if (all?.length) return all.filter((z) => z.includes("/") && !z.startsWith("Etc/"));
  } catch { /* old engine: our own list */ }
  return [...new Set(COUNTRIES.flatMap((c) => c.zones))].sort();
}
export function currencyName(code: string): string {
  try { return new Intl.DisplayNames(["en"], { type: "currency" }).of(code) ?? code; } catch { return code; }
}
export const CURRENCIES = [...new Set(COUNTRIES.map((c) => c.currency))].sort();
export function currencyDigits(code: string): number {
  try { return new Intl.NumberFormat("en-US", { style: "currency", currency: code }).resolvedOptions().maximumFractionDigits ?? 2; } catch { return 2; }
}

// ------------------------------------------------------------------ phone numbers

const latin = (v: string) => v.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0));
export const digitsOf = (v: string) => latin(v).replace(/\D/g, "");
/** One number in "+15551234567" form, or null when it cannot be one. `dial` is used when there is no country code. */
export function toE164(input: string, dial: string): string | null {
  const v = latin(input).trim().replace(/^00/, "+");
  let d = v.replace(/\D/g, "");
  if (!v.startsWith("+")) d = dial + (dial === "39" ? d : d.replace(/^0+/, ""));
  const e = `+${d}`;
  return /^\+[1-9][0-9]{6,14}$/.test(e) && d.length >= dial.length * +!v.startsWith("+") + 6 ? e : null;
}
/** Split "+971501234567" into the calling code and the rest. */
export function splitPhone(e164: string): { country: Country; rest: string } | null {
  const d = digitsOf(e164);
  const home = deviceCountry();
  const hit = [home, ...COUNTRIES].filter((c) => d.startsWith(c.dial)).sort((a, b) => b.dial.length - a.dial.length)[0];
  return hit ? { country: hit, rest: d.slice(hit.dial.length) } : null;
}
/** "+1 555 010 0021" */
export function prettyPhone(e164: string): string {
  const s = splitPhone(e164);
  if (!s) return e164;
  const r = s.rest;
  const groups = r.length === 10 ? [r.slice(0, 3), r.slice(3, 6), r.slice(6)] : r.length === 9 ? [r.slice(0, 2), r.slice(2, 5), r.slice(5)] : r.match(/.{1,3}(?!.$)|.{1,4}$/g) ?? [r];
  return `+${s.country.dial} ${groups.join(" ")}`;
}
