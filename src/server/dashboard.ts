import { withRls } from "@/lib/prisma";
import { rlsCtx, type SessionUser } from "@/lib/auth";
import { forbidden } from "@/lib/http";
import { karachiDayStart, karachiMonthStart } from "@/lib/time";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

async function monthlySeries(
  count: (from: Date, to: Date) => Promise<number>,
): Promise<{ month: string; count: number }[]> {
  const out = [];
  for (let i = 11; i >= 0; i--) {
    const from = karachiMonthStart(new Date(), -i);
    const to = karachiMonthStart(new Date(), -i + 1);
    const label = MONTHS[new Date(from.getTime() + 5 * 3600_000).getUTCMonth()] + " " + String(new Date(from.getTime() + 5 * 3600_000).getUTCFullYear()).slice(2);
    out.push({ month: label, count: await count(from, to) });
  }
  return out;
}

export async function adminDashboard(user: SessionUser) {
  if (user.role !== "SUPER_ADMIN") throw forbidden();
  return withRls(rlsCtx(user), async (tx) => {
    const live = { deletedAt: null };
    const [total, signed, pending, underReview, approved, rejected, totalUsers, managers, staff, directors, today, month] = await Promise.all([
      tx.document.count({ where: live }),
      tx.document.count({ where: { ...live, status: "SIGNED" } }),
      tx.document.count({ where: { ...live, status: "PENDING_REVIEW" } }),
      tx.document.count({ where: { ...live, status: "UNDER_REVIEW" } }),
      tx.document.count({ where: { ...live, status: "APPROVED" } }),
      tx.document.count({ where: { ...live, status: "REJECTED" } }),
      tx.user.count(),
      tx.user.count({ where: { designationType: "MANAGER" } }),
      tx.user.count({ where: { designationType: "STAFF" } }),
      tx.user.count({ where: { roleCode: "DIRECTOR" } }),
      tx.document.count({ where: { ...live, createdAt: { gte: karachiDayStart() } } }),
      tx.document.count({ where: { ...live, createdAt: { gte: karachiMonthStart() } } }),
    ]);
    const sel = { id: true, documentNo: true, title: true, status: true, createdAt: true, uploader: { select: { fullName: true } } } as const;
    const [recentUploads, pendingList, recentSigned, activity, byCategory, categories] = await Promise.all([
      tx.document.findMany({ where: live, orderBy: { createdAt: "desc" }, take: 8, select: sel }),
      tx.document.findMany({ where: { ...live, status: { in: ["PENDING_REVIEW", "UNDER_REVIEW"] } }, orderBy: { createdAt: "asc" }, take: 8, select: sel }),
      tx.signingRecord.findMany({ where: { revokedAt: null, document: { deletedAt: null, status: "SIGNED" } }, orderBy: { signedAt: "desc" }, take: 8, select: { signedAt: true, eventId: true, document: { select: { id: true, documentNo: true, title: true } } } }),
      tx.documentAuditLog.findMany({ orderBy: { createdAt: "desc" }, take: 12, select: { id: true, action: true, actorName: true, createdAt: true, documentId: true } }),
      tx.document.groupBy({ by: ["categoryId"], where: live, _count: { _all: true } }),
      tx.documentCategory.findMany({ select: { id: true, name: true } }),
    ]);
    const catName = new Map(categories.map((c) => [c.id, c.name]));
    const monthly = await monthlySeries((from, to) => tx.document.count({ where: { ...live, createdAt: { gte: from, lt: to } } }));
    return {
      stats: { total, signed, pending, underReview, approved, rejected, totalUsers, managers, staff, directors, today, month },
      recentUploads, pendingList, recentSigned, activity: activity.map((a) => ({ ...a, id: Number(a.id) })), monthly,
      byCategory: byCategory.map((b) => ({ categoryId: b.categoryId, name: b.categoryId ? catName.get(b.categoryId) ?? "—" : "Uncategorised", count: b._count._all })).sort((a, b) => b.count - a.count),
    };
  });
}

export async function directorDashboard(user: SessionUser) {
  if (user.role !== "DIRECTOR") throw forbidden();
  // Same mandatory condition as the RLS policy
  const visible = { status: "SIGNED" as const, deletedAt: null, directorVisible: true, signedVersionId: { not: null } };
  return withRls(rlsCtx(user), async (tx) => {
    const [total, recent, byCategory, categories] = await Promise.all([
      tx.document.count({ where: visible }),
      tx.signingRecord.findMany({
        where: { revokedAt: null, document: visible }, orderBy: { signedAt: "desc" }, take: 10,
        select: { signedAt: true, signerName: true, document: { select: { id: true, documentNo: true, title: true, category: { select: { name: true } } } } },
      }),
      tx.document.groupBy({ by: ["categoryId"], where: visible, _count: { _all: true } }),
      tx.documentCategory.findMany({ select: { id: true, name: true } }),
    ]);
    const catName = new Map(categories.map((c) => [c.id, c.name]));
    const monthly = await monthlySeries((from, to) => tx.signingRecord.count({ where: { revokedAt: null, signedAt: { gte: from, lt: to }, document: visible } }));
    return {
      total, recent, monthly,
      byCategory: byCategory.map((b) => ({ categoryId: b.categoryId, name: b.categoryId ? catName.get(b.categoryId) ?? "—" : "Uncategorised", count: b._count._all })),
    };
  });
}
