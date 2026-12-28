import type { Prisma } from "@prisma/client";
import type { Tx } from "./prisma";

export type Meta = { ip?: string; userAgent?: string };
export type Actor = { id: string; fullName: string } | null;

export type DocAction =
  | "UPLOAD" | "VIEW_METADATA" | "PREVIEW" | "DOWNLOAD" | "EDIT_METADATA" | "REPLACE_FILE"
  | "UNDER_REVIEW" | "APPROVE" | "SIGN" | "REVOKE_SIGNATURE" | "REJECT" | "DELETE" | "RESTORE" | "ARCHIVE"
  | "UNARCHIVE" | "VISIBILITY_CHANGE" | "UPLOAD_REJECTED_MALWARE" | "FILE_ACCESS_DENIED";

export type AdminAction =
  | "LOGIN" | "LOGIN_FAILED" | "LOGIN_LOCKED" | "LOGOUT" | "SESSION_EXPIRED" | "PASSWORD_CHANGED"
  | "PASSWORD_REQUESTED" | "PASSWORD_REQUEST_DISMISSED" | "PASSWORD_SET_BY_ADMIN" | "USER_CREATE" | "USER_UPDATE" | "USER_ACTIVATE"
  | "USER_DEACTIVATE" | "USER_UNLOCK" | "ROLE_CHANGE" | "SETTINGS_UPDATE" | "CATEGORY_CREATE" | "CATEGORY_UPDATE"
  | "EXPORT_EXCEL" | "EXPORT_PDF" | "ACCESS_DENIED";

export async function logDoc(tx: Tx, action: DocAction, actor: Actor, documentId: string | null, details: Prisma.InputJsonValue | undefined, meta: Meta) {
  // createMany = INSERT without RETURNING: non-admin roles may write but never read audit rows.
  await tx.documentAuditLog.createMany({
    data: [{ action, actorId: actor?.id, actorName: actor?.fullName, documentId, details, ip: meta.ip, userAgent: meta.userAgent }],
  });
}

export async function logAdmin(tx: Tx, action: AdminAction, actor: Actor, targetUserId: string | null, details: Prisma.InputJsonValue | undefined, meta: Meta) {
  await tx.adminAuditLog.createMany({
    data: [{ action, actorId: actor?.id, actorName: actor?.fullName, targetUserId, details, ip: meta.ip, userAgent: meta.userAgent }],
  });
}
