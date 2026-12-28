import { requirePageUser, rlsCtx } from "@/lib/auth";
import { withRls } from "@/lib/prisma";
import { CategoriesClient } from "@/components/SimpleAdminClients";

export const dynamic = "force-dynamic";

export default async function CategoriesPage() {
  const user = await requirePageUser("categories.manage");
  const cats = await withRls(rlsCtx(user), (tx) => tx.documentCategory.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { documents: true } } } }));
  return (
    <>
      <div className="page-head"><div><h1>Document Categories</h1><div className="muted">Manage the categories offered when uploading documents.</div></div></div>
      <CategoriesClient categories={cats.map((c) => ({ id: c.id, name: c.name, code: c.code, isActive: c.isActive, count: c._count.documents }))} />
    </>
  );
}
