/**
 * Creates one trial account per designation, with random passwords, for LOCAL TESTING ONLY.
 * Writes the credentials to DEMO-ACCOUNTS.md (git-ignored). Never run this against production.
 */
import { writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

if (process.env.NODE_ENV === "production" && process.env.ALLOW_DEMO_ACCOUNTS !== "true") throw new Error("Refusing to create demo accounts in production");
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_ADMIN_URL } } });

const ACCOUNTS = [
  ["demo.zonaladmin", "Demo Zonal Administrator", "SUPER_ADMIN", "ZONAL_ADMINISTRATOR", "Zonal Administrator"],
  ["demo.secretary", "Demo Secretary", "DIRECTOR", "SECRETARY", "Secretary Auqaf"],
  ["demo.diradmin", "Demo Director Administration", "DIRECTOR", "DIRECTOR_ADMINISTRATION", "Director Administration"],
  ["demo.dirstate", "Demo Director State Auqaf", "DIRECTOR", "DIRECTOR_STATE_AUQAF", "Director State Auqaf"],
  ["demo.manager", "Demo Manager", "UPLOADER", "MANAGER", "Manager"],
  ["demo.staff", "Demo Staff", "UPLOADER", "STAFF", "Staff"],
] as const;

const pw = () => "Aq!" + randomBytes(6).toString("base64url").replace(/[-_]/g, "x") + "7z";

async function main() {
  const rows: string[] = [];
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.role', 'SYSTEM', true)`;
    for (const [username, fullName, roleCode, designationType, designation] of ACCOUNTS) {
      const password = pw();
      const passwordHash = await bcrypt.hash(password, 12);
      await tx.user.upsert({
        where: { username },
        create: { username, fullName, roleCode, designationType, designation, employeeId: `DEMO-${username.split(".")[1].toUpperCase()}`, passwordHash, mustChangePassword: false, department: "Demo" },
        update: { passwordHash, isActive: true, lockedUntil: null, failedLoginCount: 0, mustChangePassword: false },
      });
      rows.push(`| ${designation} | \`${username}\` | \`${password}\` |`);
    }
  }, { timeout: 60_000 });
  writeFileSync("DEMO-ACCOUNTS.md", [
    "# Trial accounts (local testing only — do NOT use in production)",
    "",
    "Login is by **username** (there are no email logins). Address: http://localhost:3100",
    "",
    "| Designation | Username | Password |", "|---|---|---|", ...rows, "",
    "Re-run `npx tsx scripts/create-demo-accounts.ts` to generate fresh passwords.",
  ].join("\n"));
  console.log("Wrote DEMO-ACCOUNTS.md");
}
main().finally(() => prisma.$disconnect());
