// Copies the site to dist/ and writes the two addresses it needs. Set them in Vercel:
//   APP_URL        where the web app lives, like https://app.yourdomain.com
//   CONTACT_EMAIL  shown as "Write to us"
import { cpSync, mkdirSync, rmSync, writeFileSync, readFileSync } from "node:fs";
const app = (process.env.APP_URL ?? "").trim().replace(/\/+$/, ""), mail = (process.env.CONTACT_EMAIL ?? "").trim();
if (app && !/^https?:\/\/[^\s"'<>]+$/.test(app)) throw new Error("APP_URL must look like https://app.example.com");
if (mail && !/^[^\s@"'<>?]+@[^\s@"'<>?]+$/.test(mail)) throw new Error("CONTACT_EMAIL is not an email address");
rmSync("dist", { recursive: true, force: true });
mkdirSync("dist");
for (const f of ["site.css", "logo.svg", "favicon.png", "fonts", "shots"]) cpSync(f, `dist/${f}`, { recursive: true });
writeFileSync("dist/index.html", readFileSync("index.html", "utf8"));
writeFileSync("dist/site.js", `window.CLOSEOUT=${JSON.stringify({ app, mail })};\n` + readFileSync("site.js", "utf8"));
console.log(`site built. app: ${app || "not set"}, mail: ${mail || "not set"}`);
