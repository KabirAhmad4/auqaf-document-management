import { api, clientMeta, json, notFound } from "@/lib/http";
import { requireApiUser, rlsCtx, actorOf } from "@/lib/auth";
import { withRls } from "@/lib/prisma";
import { logAdmin } from "@/lib/audit";
import { categorySchema } from "@/server/schemas";

type Ctx = { params: Promise<{ id: string }> };

/** Categories are never deleted (documents reference them); deactivate instead. */
export const PATCH = api<Ctx>(async (req, { params }) => {
  const user = await requireApiUser("categories.manage");
  const id = (await params).id;
  const b = categorySchema.partial().parse(await req.json());
  return json(
    await withRls(rlsCtx(user), async (tx) => {
      const before = await tx.documentCategory.findUnique({ where: { id } });
      if (!before) throw notFound();
      const c = await tx.documentCategory.update({ where: { id }, data: b });
      await logAdmin(tx, "CATEGORY_UPDATE", actorOf(user), null, { id, before: { name: before.name, code: before.code, isActive: before.isActive }, after: b }, clientMeta(req));
      return c;
    }),
  );
});
