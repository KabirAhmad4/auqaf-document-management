import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { withRls, withSystem } from "@/lib/prisma";
import { actorOf, rlsCtx, type SessionUser } from "@/lib/auth";
import { logAdmin, type Meta } from "@/lib/audit";
import { badRequest, forbidden, notFound } from "@/lib/http";
import { hashPassword, passwordPolicyErrors, verifyPassword } from "@/lib/password";
import { isValidDesignation, type RoleCode } from "@/lib/rbac";

const opt = z.string().trim().max(200).optional().nullable().transform((v) => (v ? v : null));

export const userCreateSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  designation: z.string().trim().min(2).max(120),
  designationType: z.enum(["ZONAL_ADMINISTRATOR", "SECRETARY", "DIRECTOR_ADMINISTRATION", "DIRECTOR_STATE_AUQAF", "MANAGER", "STAFF"]),
  department: opt,
  mobile: z.string().trim().regex(/^[0-9+\-\s]{7,20}$/, "invalid mobile number").optional().nullable().or(z.literal("")).transform((v) => v || null),
  email: z.string().trim().email().max(160).optional().nullable().or(z.literal("")).transform((v) => v || null),
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,40}$/, "3-40 chars: letters, digits, . _ -"),
  roleCode: z.enum(["SUPER_ADMIN", "DIRECTOR", "UPLOADER"]),
  password: z.string().min(1).max(128),
});
export const userUpdateSchema = userCreateSchema.omit({ password: true, username: true }).partial().extend({ isActive: z.boolean().optional(), unlock: z.boolean().optional() });

const publicUser = {
  id: true, fullName: true, employeeId: true, designation: true, designationType: true, department: true, mobile: true, email: true,
  username: true, roleCode: true, isActive: true, lockedUntil: true, lastLoginAt: true, createdAt: true, mustChangePassword: true,
} as const;

/** Employee IDs are assigned by the system and never typed or changed: AQR-MGR-001, AQR-MGR-002, ... */
const ID_PREFIX = {
  ZONAL_ADMINISTRATOR: "AQR-ZA-", SECRETARY: "AQR-SEC-", DIRECTOR_ADMINISTRATION: "AQR-DA-",
  DIRECTOR_STATE_AUQAF: "AQR-DS-", MANAGER: "AQR-MGR-", STAFF: "AQR-STF-",
} as const;

async function nextEmployeeId(tx: Prisma.TransactionClient, type: keyof typeof ID_PREFIX) {
  const prefix = ID_PREFIX[type];
  // Held until commit, so two users created at the same moment cannot get the same number.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('auqaf.employee_id'))`;
  const rows = await tx.user.findMany({ where: { employeeId: { startsWith: prefix } }, select: { employeeId: true } });
  const used = rows.map((r) => r.employeeId.slice(prefix.length)).filter((n) => /^\d{1,9}$/.test(n)).map(Number);
  return prefix + String(Math.max(0, ...used) + 1).padStart(3, "0");
}

function requireAdmin(u: SessionUser) {
  if (u.role !== "SUPER_ADMIN") throw forbidden();
}

export async function listUsers(user: SessionUser, q: { q?: string; role?: string; status?: string }) {
  requireAdmin(user);
  return withRls(rlsCtx(user), (tx) =>
    tx.user.findMany({
      where: {
        ...(q.role ? { roleCode: q.role } : {}),
        ...(q.status === "active" ? { isActive: true } : q.status === "inactive" ? { isActive: false } : {}),
        ...(q.q ? { OR: [{ fullName: { contains: q.q, mode: "insensitive" } }, { username: { contains: q.q, mode: "insensitive" } }, { employeeId: { contains: q.q, mode: "insensitive" } }] } : {}),
      },
      orderBy: [{ roleCode: "asc" }, { fullName: "asc" }],
      select: { ...publicUser, _count: { select: { documents: true } } },
    }),
  );
}

export async function createUser(user: SessionUser, input: z.infer<typeof userCreateSchema>, meta: Meta) {
  requireAdmin(user);
  if (!isValidDesignation(input.roleCode as RoleCode, input.designationType)) throw badRequest("Designation does not match the selected role");
  const pwErr = passwordPolicyErrors(input.password, input.roleCode);
  if (pwErr.length) throw badRequest("Password must contain " + pwErr.join(", "));
  const passwordHash = await hashPassword(input.password);
  return withRls(rlsCtx(user), async (tx) => {
    const clash = await tx.user.findUnique({ where: { username: input.username }, select: { id: true } });
    if (clash) throw badRequest("Username already exists");
    const employeeId = await nextEmployeeId(tx, input.designationType);
    const { password: _p, ...data } = input;
    const created = await tx.user.create({ data: { ...data, employeeId, passwordHash, mustChangePassword: false, createdById: user.id }, select: publicUser });
    await logAdmin(tx, "USER_CREATE", actorOf(user), created.id, { username: created.username, employeeId, role: created.roleCode, designation: created.designation }, meta);
    return created;
  });
}

export async function updateUser(user: SessionUser, id: string, input: z.infer<typeof userUpdateSchema>, meta: Meta) {
  requireAdmin(user);
  return withRls(rlsCtx(user), async (tx) => {
    const before = await tx.user.findUnique({ where: { id }, select: publicUser });
    if (!before) throw notFound("User not found");
    if (id === user.id) {
      // Prevent self-lockout / self role changes
      if (input.roleCode && input.roleCode !== before.roleCode) throw forbidden("You cannot change your own role");
      if (input.isActive === false) throw forbidden("You cannot deactivate your own account");
    }
    const role = (input.roleCode ?? before.roleCode) as RoleCode;
    const desig = input.designationType ?? before.designationType;
    if (!isValidDesignation(role, desig)) throw badRequest("Designation does not match the selected role");
    if (before.roleCode === "SUPER_ADMIN" && (role !== "SUPER_ADMIN" || input.isActive === false)) {
      const admins = await tx.user.count({ where: { roleCode: "SUPER_ADMIN", isActive: true } });
      if (admins <= 1) throw badRequest("At least one active Zonal Administrator account must remain");
    }
    if (role === "SUPER_ADMIN" && before.roleCode !== "SUPER_ADMIN") throw badRequest("Create a new account for a Zonal Administrator: that role needs a strong password");
    const { unlock, ...rest } = input;
    const updated = await tx.user.update({
      where: { id },
      data: { ...rest, ...(unlock ? { lockedUntil: null, failedLoginCount: 0 } : {}) },
      select: publicUser,
    });
    // Deactivation or role change revokes all sessions immediately
    if (input.isActive === false || (input.roleCode && input.roleCode !== before.roleCode)) {
      await tx.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    }
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    for (const k of Object.keys(rest) as (keyof typeof rest)[]) {
      if ((before as Record<string, unknown>)[k] !== rest[k]) changes[k] = { from: (before as Record<string, unknown>)[k] ?? null, to: rest[k] ?? null };
    }
    const actor = actorOf(user);
    if (input.isActive === true && !before.isActive) await logAdmin(tx, "USER_ACTIVATE", actor, id, undefined, meta);
    if (input.isActive === false && before.isActive) await logAdmin(tx, "USER_DEACTIVATE", actor, id, undefined, meta);
    if (input.roleCode && input.roleCode !== before.roleCode) await logAdmin(tx, "ROLE_CHANGE", actor, id, { from: before.roleCode, to: input.roleCode }, meta);
    if (unlock) await logAdmin(tx, "USER_UNLOCK", actor, id, undefined, meta);
    if (Object.keys(changes).length) await logAdmin(tx, "USER_UPDATE", actor, id, { changes } as never, meta);
    return updated;
  });
}

/** "Forgot password": records one open request per active user for the Zonal Administrator. */
export async function requestPassword(username: string, meta: Meta) {
  await withSystem(async (tx) => {
    const u = await tx.user.findUnique({ where: { username: username.trim().toLowerCase() }, select: { id: true, fullName: true, isActive: true } });
    if (!u?.isActive) return; // the caller gets the same reply either way
    if (await tx.passwordRequest.findFirst({ where: { userId: u.id, resolvedAt: null }, select: { id: true } })) return;
    await tx.passwordRequest.create({ data: { userId: u.id } });
    await logAdmin(tx, "PASSWORD_REQUESTED", null, u.id, undefined, meta);
  });
}

export async function listPasswordRequests(user: SessionUser) {
  requireAdmin(user);
  const rows = await withRls(rlsCtx(user), (tx) =>
    tx.passwordRequest.findMany({
      where: { resolvedAt: null, user: { isActive: true } }, orderBy: { createdAt: "asc" }, distinct: ["userId"],
      select: { userId: true, createdAt: true, user: { select: { fullName: true, username: true, designation: true } } },
    }),
  );
  return rows.map((r) => ({ userId: r.userId, createdAt: r.createdAt, ...r.user }));
}

export async function dismissPasswordRequest(user: SessionUser, userId: string, meta: Meta) {
  requireAdmin(user);
  await withRls(rlsCtx(user), async (tx) => {
    const { count } = await tx.passwordRequest.updateMany({ where: { userId, resolvedAt: null }, data: { resolvedAt: new Date() } });
    if (count) await logAdmin(tx, "PASSWORD_REQUEST_DISMISSED", actorOf(user), userId, undefined, meta);
  });
}

/** Zonal Administrator sets a user's password. The user may keep it. The password itself is never logged. */
export async function setUserPassword(user: SessionUser, id: string, password: string, meta: Meta) {
  requireAdmin(user);
  if (id === user.id) throw badRequest("Use Change Password for your own account");
  const passwordHash = await hashPassword(password);
  await withRls(rlsCtx(user), async (tx) => {
    const target = await tx.user.findUnique({ where: { id }, select: { roleCode: true } });
    if (!target) throw notFound("User not found");
    const errs = passwordPolicyErrors(password, target.roleCode);
    if (errs.length) throw badRequest("Administrator password must contain " + errs.join(", "));
    await tx.user.update({ where: { id }, data: { passwordHash, mustChangePassword: false, passwordChangedAt: new Date(), failedLoginCount: 0, lockedUntil: null }, select: { id: true } });
    await tx.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    await tx.passwordRequest.updateMany({ where: { userId: id, resolvedAt: null }, data: { resolvedAt: new Date() } });
    await logAdmin(tx, "PASSWORD_SET_BY_ADMIN", actorOf(user), id, undefined, meta);
  });
}

export async function changeOwnPassword(user: SessionUser, current: string, next: string, meta: Meta) {
  const errs = passwordPolicyErrors(next, user.role);
  if (errs.length) throw badRequest("Password must contain " + errs.join(", "));
  if (current === next) throw badRequest("The new password must be different");
  await withSystem(async (tx) => {
    const u = await tx.user.findUnique({ where: { id: user.id }, select: { passwordHash: true } });
    if (!u || !(await verifyPassword(current, u.passwordHash))) throw badRequest("Current password is incorrect");
    await tx.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(next), mustChangePassword: false, passwordChangedAt: new Date() } });
    // Revoke all other sessions
    await tx.session.updateMany({ where: { userId: user.id, revokedAt: null, NOT: { id: user.sessionId } }, data: { revokedAt: new Date() } });
    await logAdmin(tx, "PASSWORD_CHANGED", actorOf(user), user.id, undefined, meta);
  });
}
