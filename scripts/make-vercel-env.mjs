/**
 * Asks for the Neon connection string and writes vercel.env (git-ignored), ready
 * to import under Vercel > Environment Variables. All secrets are generated
 * locally with a secure random generator; nothing is sent anywhere.
 *
 *   node scripts/make-vercel-env.mjs
 */
import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";

const FILE = "vercel.env";
if (existsSync(FILE)) {
  console.error(`${FILE} already exists. Its APP_SECRET must stay the same once the site is live, so it is not overwritten.`);
  process.exit(1);
}
const rl = createInterface({ input: process.stdin, output: process.stdout });
const raw = (await rl.question("Paste the Neon connection string (postgresql://...): ")).trim().replace(/^psql\s+/, "").replace(/^['"]|['"]$/g, "");
rl.close();

let admin;
try { admin = new URL(raw); } catch { /* handled below */ }
if (!admin || !/^postgres(ql)?:$/.test(admin.protocol) || !admin.username || !admin.password || admin.password.includes("*")) {
  console.error("That is not a complete connection string. In Neon click Connect, then Show password, then copy.");
  process.exit(1);
}
const secret = (n) => randomBytes(n).toString("base64url");
// Setup uses the direct address; the running app uses Neon's connection pooler.
admin.hostname = admin.hostname.replace("-pooler.", ".");
const app = new URL(admin);
app.username = "auqaf_app";
app.password = secret(32);
if (app.hostname.endsWith(".neon.tech")) {
  app.hostname = app.hostname.replace(/^([^.]+)\./, "$1-pooler.");
  app.searchParams.set("pgbouncer", "true");
}
app.searchParams.set("connect_timeout", "15");
const adminPassword = `Aq!${secret(9)}7z`;

writeFileSync(FILE, [
  `DATABASE_URL="${app}"`,
  `DATABASE_ADMIN_URL="${admin}"`,
  `DATABASE_APP_ROLE="auqaf_app"`,
  `APP_SECRET="${secret(48)}"`,
  `STORAGE_DRIVER="gdrive"`,
  `MALWARE_SCAN_REQUIRED="false"`,
  `SEED_ADMIN_USERNAME="zonal.admin"`,
  `SEED_ADMIN_PASSWORD="${adminPassword}"`,
  "",
].join("\n"), { mode: 0o600 });
console.log(`\nWrote ${FILE}. Import it in Vercel, and keep it private.\nFirst login: username zonal.admin, password is SEED_ADMIN_PASSWORD in that file (you must change it at first login).`);
