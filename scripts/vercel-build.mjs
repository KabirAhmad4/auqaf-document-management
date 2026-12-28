/**
 * Build command on Vercel. Production deployments also bring the database up to
 * date (tables, security policies, first administrator); preview deployments
 * never touch the database.
 */
import { spawnSync } from "node:child_process";

const run = (cmd) => {
  console.log(`\n> ${cmd}`);
  const r = spawnSync(cmd, { stdio: "inherit", shell: true });
  if (r.status !== 0) process.exit(r.status ?? 1);
};

const production = process.env.VERCEL_ENV === "production";
if (production) {
  const missing = ["DATABASE_URL", "DATABASE_ADMIN_URL", "APP_SECRET"].filter((k) => !process.env[k]);
  if (missing.length) {
    console.error(`Missing environment variables: ${missing.join(", ")} (Vercel > Project > Settings > Environment Variables)`);
    process.exit(1);
  }
}

run("npx prisma generate");
if (production) {
  // Without --accept-data-loss, so a change that would drop data stops the deployment instead.
  run("npx prisma db push --skip-generate");
  run("npx tsx scripts/apply-security.ts");
  run("npx tsx prisma/seed.ts");
} else {
  console.log("Not a production deployment: database setup skipped.");
}
run("npx next build");
