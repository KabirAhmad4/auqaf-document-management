/**
 * Seeds reference data (roles, default settings, standard categories) and the
 * FIRST Zonal Administrator account from environment variables.
 * Runs as the database OWNER (DATABASE_ADMIN_URL) with SYSTEM RLS context.
 * No demo users or demo documents are created.
 */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const url = process.env.DATABASE_ADMIN_URL ?? process.env.DATABASE_URL;
const prisma = new PrismaClient({ datasources: { db: { url } } });

/** Generous limits: the build server may be far from the database. */
const TX = { timeout: 60_000, maxWait: 20_000 };

const ROLES = [
  { code: "SUPER_ADMIN", name: "Zonal Administrator", description: "Complete control of the system" },
  { code: "DIRECTOR", name: "Directorial Viewer", description: "Secretary, Director Administration, Director State Auqaf — signed documents only" },
  { code: "UPLOADER", name: "Uploader", description: "Managers and Staff — upload and view own submission history only" },
];

const CATEGORIES = [
  ["Official Orders / Notifications", "ORDER"], ["Correspondence / Letters", "CORR"], ["Office Memoranda", "MEMO"],
  ["Waqf Property Records", "PROP"], ["Finance & Accounts", "FIN"], ["Establishment / HR", "HR"],
  ["Legal / Court Cases", "LEGAL"], ["Shrines & Mosques Administration", "SHRINE"], ["Audit Reports", "AUDIT"],
  ["Tenders & Procurement", "PROC"], ["Minutes of Meetings", "MOM"], ["Miscellaneous", "MISC"],
];

function policyErrors(pw: string) {
  const e: string[] = [];
  if (pw.length < 10) e.push(">=10 chars");
  if (!/[a-z]/.test(pw) || !/[A-Z]/.test(pw) || !/[0-9]/.test(pw) || !/[^A-Za-z0-9]/.test(pw)) e.push("upper, lower, digit and symbol");
  return e;
}

async function main() {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.role', 'SYSTEM', true)`;
    for (const r of ROLES) await tx.role.upsert({ where: { code: r.code }, create: r, update: { name: r.name, description: r.description } });
  }, TX);
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.role', 'SUPER_ADMIN', true)`;
    for (const [name, code] of CATEGORIES)
      await tx.documentCategory.upsert({ where: { code }, create: { name, code }, update: {} });
  }, TX);

  const username = process.env.SEED_ADMIN_USERNAME?.trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!username || !password) {
    console.log("SEED_ADMIN_USERNAME / SEED_ADMIN_PASSWORD not set — skipping first administrator.");
    return;
  }
  const errs = policyErrors(password);
  if (errs.length) throw new Error("SEED_ADMIN_PASSWORD must have " + errs.join(", "));
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.role', 'SYSTEM', true)`;
    const existing = await tx.user.findUnique({ where: { username } });
    if (existing) {
      console.log(`Administrator "${username}" already exists — not modified.`);
      return;
    }
    const u = await tx.user.create({
      data: {
        username, passwordHash: await bcrypt.hash(password, 12), roleCode: "SUPER_ADMIN", designationType: "ZONAL_ADMINISTRATOR",
        designation: "Zonal Administrator", fullName: process.env.SEED_ADMIN_FULL_NAME || "Zonal Administrator",
        employeeId: process.env.SEED_ADMIN_EMPLOYEE_ID || "AQR-ZA-001", email: process.env.SEED_ADMIN_EMAIL || null,
        department: "Zonal Office Rawalpindi", mustChangePassword: true,
      },
    });
    await tx.adminAuditLog.createMany({ data: [{ action: "USER_CREATE", actorName: "SYSTEM (seed)", targetUserId: u.id, details: { username, role: "SUPER_ADMIN" } }] });
    console.log(`Created Zonal Administrator "${username}". Password change is required at first login.`);
  }, TX);
}

main().then(() => prisma.$disconnect()).catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
