import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { withSystem } from "./prisma";
import { randomToken, sha256, verifyPassword, dummyVerify } from "./password";
import { getSettings } from "./settings";
import { logAdmin, type Meta } from "./audit";
import { ApiError, forbidden, unauthorized } from "./http";
import { can, type Permission, type RoleCode } from "./rbac";

export const SESSION_COOKIE = process.env.NODE_ENV === "production" ? "__Host-aqr_session" : "aqr_session";
const REMEMBER_DAYS = Number(process.env.SESSION_REMEMBER_DAYS || 30);
const ABSOLUTE_HOURS = Number(process.env.SESSION_ABSOLUTE_HOURS || 8);
const MAX_FAILURES = Number(process.env.LOGIN_MAX_FAILURES || 5);
const LOCK_MINUTES = Number(process.env.LOGIN_LOCK_MINUTES || 15);

export type SessionUser = {
  id: string;
  sessionId: string;
  fullName: string;
  username: string;
  role: RoleCode;
  designation: string;
  designationType: string;
  mustChangePassword: boolean;
  remember: boolean;
};

export const rlsCtx = (u: SessionUser) => ({ userId: u.id, role: u.role });
export const actorOf = (u: SessionUser) => ({ id: u.id, fullName: u.fullName });

type LoginOutcome =
  | { ok: true; token: string; expiresAt: Date; user: SessionUser }
  | { ok: false; status: number; message: string };

export async function login(username: string, password: string, remember: boolean, meta: Meta): Promise<{ token: string; expiresAt: Date; user: SessionUser }> {
  const uname = username.trim().toLowerCase();
  // Failures are RETURNED (not thrown) so that the failure counter, lockout and
  // audit records are committed. The error is raised after the transaction.
  const outcome = await withSystem<LoginOutcome>(async (tx) => {
    const since = new Date(Date.now() - 15 * 60_000);
    const [ipFails, userFails] = await Promise.all([
      tx.loginAttempt.count({ where: { ip: meta.ip ?? "unknown", success: false, createdAt: { gte: since } } }),
      tx.loginAttempt.count({ where: { username: uname, success: false, createdAt: { gte: since } } }),
    ]);
    if (ipFails >= 30 || userFails >= 15) {
      return { ok: false, status: 429, message: "Too many login attempts. Please wait 15 minutes and try again." };
    }

    const user = await tx.user.findUnique({ where: { username: uname } });
    const fail = async (reason: string, status: number, message: string): Promise<LoginOutcome> => {
      await tx.loginAttempt.create({ data: { ip: meta.ip ?? "unknown", username: uname, success: false } });
      await logAdmin(tx, "LOGIN_FAILED", null, user?.id ?? null, { username: uname, reason }, meta);
      return { ok: false, status, message };
    };
    const INVALID = "Invalid username or password";

    if (!user) {
      await dummyVerify(password);
      return fail("unknown user", 401, INVALID);
    }
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      return fail("locked", 423, "Account temporarily locked after repeated failed attempts. Try again later or contact the Zonal Administrator.");
    }
    const ok = await verifyPassword(password, user.passwordHash);
    if (!ok) {
      const count = user.failedLoginCount + 1;
      const lock = count >= MAX_FAILURES;
      await tx.user.update({
        where: { id: user.id },
        data: { failedLoginCount: lock ? 0 : count, lockedUntil: lock ? new Date(Date.now() + LOCK_MINUTES * 60_000) : undefined },
      });
      if (lock) await logAdmin(tx, "LOGIN_LOCKED", null, user.id, { minutes: LOCK_MINUTES }, meta);
      return fail("bad password", 401, INVALID);
    }
    if (!user.isActive) {
      return fail("inactive", 403, "This account has been deactivated. Contact the Zonal Administrator.");
    }

    const token = randomToken();
    const expiresAt = new Date(Date.now() + (remember ? REMEMBER_DAYS * 24 : ABSOLUTE_HOURS) * 3600_000);
    const session = await tx.session.create({
      data: { tokenHash: sha256(token), userId: user.id, expiresAt, remember, ip: meta.ip, userAgent: meta.userAgent },
    });
    await tx.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() } });
    await tx.loginAttempt.create({ data: { ip: meta.ip ?? "unknown", username: uname, success: true } });
    await logAdmin(tx, "LOGIN", { id: user.id, fullName: user.fullName }, user.id, undefined, meta);
    // housekeeping: prune old rate-limit rows
    await tx.loginAttempt.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 7 * 86400_000) } } });

    return {
      ok: true, token, expiresAt,
      user: {
        id: user.id, sessionId: session.id, fullName: user.fullName, username: user.username, role: user.roleCode as RoleCode,
        designation: user.designation, designationType: user.designationType, mustChangePassword: user.mustChangePassword, remember,
      },
    };
  });
  if (!outcome.ok) throw new ApiError(outcome.status, outcome.message);
  return outcome;
}

async function validateToken(token: string): Promise<SessionUser | null> {
  return withSystem(async (tx) => {
    const s = await tx.session.findUnique({ where: { tokenHash: sha256(token) }, include: { user: true } });
    if (!s || s.revokedAt || !s.user.isActive) return null;
    const now = Date.now();
    const settings = await getSettings(tx);
    if (s.expiresAt.getTime() < now || (!s.remember && s.lastSeenAt.getTime() + settings.sessionIdleMinutes * 60_000 < now)) {
      await tx.session.update({ where: { id: s.id }, data: { revokedAt: new Date() } });
      await logAdmin(tx, "SESSION_EXPIRED", { id: s.user.id, fullName: s.user.fullName }, s.user.id, undefined, {});
      return null;
    }
    if (now - s.lastSeenAt.getTime() > 30_000) await tx.session.update({ where: { id: s.id }, data: { lastSeenAt: new Date() } });
    const u = s.user;
    return {
      id: u.id, sessionId: s.id, fullName: u.fullName, username: u.username, role: u.roleCode as RoleCode,
      designation: u.designation, designationType: u.designationType, mustChangePassword: u.mustChangePassword, remember: s.remember,
    };
  });
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token || token.length > 100) return null;
  return validateToken(token);
}

/** For API routes. Throws 401/403. Password-change-required users can only reach auth endpoints. */
export async function requireApiUser(...perms: Permission[]): Promise<SessionUser> {
  const u = await getSessionUser();
  if (!u) throw unauthorized();
  if (u.mustChangePassword) throw new ApiError(403, "You must change your password before continuing", "PASSWORD_CHANGE_REQUIRED");
  for (const p of perms) if (!can(u.role, p)) throw forbidden();
  return u;
}

/** For server pages. Redirects instead of throwing. */
export async function requirePageUser(...perms: Permission[]): Promise<SessionUser> {
  const u = await getSessionUser();
  if (!u) redirect("/login");
  if (u.mustChangePassword) redirect("/change-password");
  for (const p of perms) if (!can(u.role, p)) redirect("/dashboard?denied=1");
  return u;
}

export async function revokeSession(sessionId: string) {
  await withSystem((tx) => tx.session.update({ where: { id: sessionId }, data: { revokedAt: new Date() } }));
}

export function sessionCookieOptions(expires: Date) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict" as const,
    path: "/",
    expires,
  };
}
