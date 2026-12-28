import { Prisma } from "@prisma/client";
import { withSystem } from "@/lib/prisma";
import type { SessionUser } from "@/lib/auth";
import { forbidden } from "@/lib/http";
import { driveQuota, getConnection } from "@/lib/gdrive";

/** Storage panel: Zonal Administrator, Secretary and Managers (per request). */
export function canViewStorage(u: Pick<SessionUser, "role" | "designationType">) {
  return u.role === "SUPER_ADMIN" || u.designationType === "SECRETARY" || u.designationType === "MANAGER";
}

/**
 * Aggregates only (counts and sizes) — never titles or files. Scope follows each
 * role's document rules: Administrator = all, Secretary = signed documents only,
 * Manager = own uploads only.
 */
export async function storageOverview(user: SessionUser) {
  if (!canViewStorage(user)) throw forbidden();
  const scope =
    user.role === "SUPER_ADMIN" ? Prisma.sql`d.deleted_at IS NULL`
    : user.role === "DIRECTOR" ? Prisma.sql`d.status = 'SIGNED' AND d.deleted_at IS NULL AND d.director_visible`
    : Prisma.sql`d.uploader_id = ${user.id}::uuid`;
  const scopeLabel = user.role === "SUPER_ADMIN" ? "All documents" : user.role === "DIRECTOR" ? "Signed documents" : "Your uploads";

  const rows = await withSystem((tx) =>
    tx.$queryRaw<{ category: string | null; docs: number; bytes: bigint }[]>`
      SELECT c.name AS category, COUNT(DISTINCT d.id)::int AS docs, COALESCE(SUM(v.size_bytes), 0)::bigint AS bytes
      FROM documents d
      LEFT JOIN document_categories c ON c.id = d.category_id
      LEFT JOIN document_versions v ON v.document_id = d.id
      WHERE ${scope}
      GROUP BY c.name ORDER BY bytes DESC`,
  );
  const categories = await withSystem((tx) => tx.documentCategory.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { name: true } }));
  const byCat = new Map(rows.map((r) => [r.category ?? "Uncategorised", { docs: r.docs, bytes: Number(r.bytes) }]));
  const list = [...categories.map((c) => c.name), ...(byCat.has("Uncategorised") ? ["Uncategorised"] : [])].map((name) => ({ name, ...(byCat.get(name) ?? { docs: 0, bytes: 0 }) }));

  let drive: Awaited<ReturnType<typeof driveQuota>> = null;
  let driveError: string | null = null;
  try { drive = await driveQuota(); } catch (e) { driveError = (e as Error).message; }
  const conn = await getConnection().catch(() => null);
  return {
    scopeLabel,
    totals: { docs: list.reduce((a, c) => a + c.docs, 0), bytes: list.reduce((a, c) => a + c.bytes, 0) },
    categories: list,
    drive: drive ? { limit: drive.limit, usage: drive.usage, free: drive.limit ? Math.max(0, drive.limit - drive.usage) : null, email: user.role === "SUPER_ADMIN" ? drive.email : undefined } : null,
    driveConnected: !!conn,
    driveError: user.role === "SUPER_ADMIN" ? driveError : driveError ? "Storage information is temporarily unavailable" : null,
  };
}
