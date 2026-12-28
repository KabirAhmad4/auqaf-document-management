import { withRls } from "@/lib/prisma";
import { rlsCtx, type SessionUser } from "@/lib/auth";
import { forbidden } from "@/lib/http";
import { parseKarachiDate } from "@/lib/time";

export async function queryAudit(user: SessionUser, q: Record<string, string | undefined>) {
  if (user.role !== "SUPER_ADMIN") throw forbidden();
  const kind = q.kind === "admin" ? "admin" : "document";
  const page = Math.max(1, Number(q.page) || 1);
  const pageSize = 50;
  const createdAt: { gte?: Date; lt?: Date } = {};
  if (q.from && /^\d{4}-\d{2}-\d{2}$/.test(q.from)) createdAt.gte = parseKarachiDate(q.from);
  if (q.to && /^\d{4}-\d{2}-\d{2}$/.test(q.to)) createdAt.lt = new Date(parseKarachiDate(q.to).getTime() + 86400_000);
  const base = {
    ...(q.action ? { action: q.action } : {}),
    ...(q.actor ? { actorName: { contains: q.actor, mode: "insensitive" as const } } : {}),
    ...(createdAt.gte || createdAt.lt ? { createdAt } : {}),
  };
  return withRls(rlsCtx(user), async (tx) => {
    if (kind === "admin") {
      const [total, rows] = await Promise.all([
        tx.adminAuditLog.count({ where: base }),
        tx.adminAuditLog.findMany({ where: base, orderBy: { createdAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize }),
      ]);
      return { kind, total, page, pages: Math.max(1, Math.ceil(total / pageSize)), rows: rows.map((r) => ({ ...r, id: Number(r.id) })) };
    }
    const where = { ...base, ...(q.documentId ? { documentId: q.documentId } : {}) };
    const [total, rows] = await Promise.all([
      tx.documentAuditLog.count({ where }),
      tx.documentAuditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize }),
    ]);
    const ids = [...new Set(rows.map((r) => r.documentId).filter(Boolean))] as string[];
    const docs = await tx.document.findMany({ where: { id: { in: ids } }, select: { id: true, documentNo: true } });
    const no = new Map(docs.map((d) => [d.id, d.documentNo]));
    return { kind, total, page, pages: Math.max(1, Math.ceil(total / pageSize)), rows: rows.map((r) => ({ ...r, id: Number(r.id), documentNo: r.documentId ? no.get(r.documentId) ?? null : null })) };
  });
}
