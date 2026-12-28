/**
 * Applies prisma/sql/security.sql (RLS policies, grants, audit triggers) using
 * the OWNER connection DATABASE_ADMIN_URL. Creates the runtime role from the
 * user/password in DATABASE_URL if it does not exist yet, then proves that the
 * runtime connection really is subject to row-level security.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Client, escapeIdentifier, escapeLiteral } from "pg";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function connect(url: string) {
  const c = new Client({ connectionString: url, connectionTimeoutMillis: 20_000 });
  await c.connect();
  return c;
}

/** 28P01 = wrong password, 28000 = invalid authorization */
const isAuthError = (e: unknown) => ["28P01", "28000"].includes((e as { code?: string }).code ?? "");

async function main() {
  const adminUrl = process.env.DATABASE_ADMIN_URL;
  const appUrl = process.env.DATABASE_URL;
  if (!adminUrl) throw new Error("DATABASE_ADMIN_URL is not set");
  if (!appUrl) throw new Error("DATABASE_URL is not set");
  const parsed = new URL(appUrl);
  const urlUser = decodeURIComponent(parsed.username);
  const password = decodeURIComponent(parsed.password);
  const role = process.env.DATABASE_APP_ROLE || urlUser;
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(role)) throw new Error("DATABASE_APP_ROLE must be a simple lower-case identifier");
  if (urlUser !== role) throw new Error(`DATABASE_URL must log in as the runtime role "${role}", not "${urlUser}"`);
  if (role === decodeURIComponent(new URL(adminUrl).username)) throw new Error("DATABASE_URL must not use the owner account: row-level security would be bypassed");

  const sql = readFileSync(join(__dirname, "..", "prisma", "sql", "security.sql"), "utf8").replaceAll(":APP_ROLE", role);
  const admin = await connect(adminUrl);
  try {
    const attrs = () => admin.query("SELECT rolbypassrls, rolsuper FROM pg_roles WHERE rolname = $1", [role]);
    let r = await attrs();
    if (r.rowCount === 0) {
      if (password.length < 16) throw new Error("The password in DATABASE_URL must have at least 16 characters");
      // New roles are NOSUPERUSER NOBYPASSRLS by default; verified below.
      await admin.query(`CREATE ROLE ${escapeIdentifier(role)} LOGIN PASSWORD ${escapeLiteral(password)}`);
      console.log(`Created runtime role ${role}`);
      r = await attrs();
    }
    if (r.rows[0].rolbypassrls || r.rows[0].rolsuper) throw new Error(`Role ${role} must not be SUPERUSER or BYPASSRLS.`);
    await admin.query("BEGIN");
    try {
      await admin.query(sql);
      await admin.query("COMMIT");
    } catch (e) {
      await admin.query("ROLLBACK").catch(() => {});
      throw e;
    }
    await verifyRuntime(admin, appUrl, role, password);
    console.log(`Security policies applied; runtime role: ${role}`);
  } finally {
    await admin.end();
  }
}

/** Logs in with DATABASE_URL and fails the deployment if RLS would not protect the data. */
async function verifyRuntime(admin: Client, appUrl: string, role: string, password: string) {
  let app: Client | null = null;
  for (let attempt = 1; !app; attempt++) {
    try {
      app = await connect(appUrl);
    } catch (e) {
      if (!isAuthError(e) || attempt >= 5) throw e;
      // DATABASE_URL is the source of truth: after a password change there, bring the role in line.
      if (attempt === 1) await admin.query(`ALTER ROLE ${escapeIdentifier(role)} PASSWORD ${escapeLiteral(password)}`);
      await sleep(1000 * attempt);
    }
  }
  try {
    const { rows } = await app.query(
      `SELECT current_user::text AS who, r.rolsuper, r.rolbypassrls,
              EXISTS (SELECT 1 FROM pg_tables t WHERE t.schemaname = 'public' AND pg_has_role(current_user, t.tableowner, 'MEMBER')) AS owns,
              (SELECT count(*)::int FROM users) AS visible_users, (SELECT count(*)::int FROM documents) AS visible_docs
       FROM pg_roles r WHERE r.rolname = current_user`,
    );
    const v = rows[0];
    if (v.who !== role || v.rolsuper || v.rolbypassrls || v.owns || v.visible_users || v.visible_docs)
      throw new Error("Runtime role check failed: row-level security does not protect the DATABASE_URL connection");
  } finally {
    await app.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
