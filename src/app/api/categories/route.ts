import { api, badRequest, clientMeta, json } from "@/lib/http";
import { requireApiUser, rlsCtx, actorOf } from "@/lib/auth";
import { withRls } from "@/lib/prisma";
import { logAdmin } from "@/lib/audit";
import { categorySchema } from "@/server/schemas";

export const GET = api(async () => {
  const user = await requireApiUser();
  return json(await withRls(rlsCtx(user), (tx) => tx.documentCategory.findMany({ where: user.role === "SUPER_ADMIN" ? {} : { isActive: true }, orderBy: { name: "asc" } })));
});

export const POST = api(async (req) => {
  const user = await requireApiUser("categories.manage");
  const b = categorySchema.parse(await req.json());
  return json(
    await withRls(rlsCtx(user), async (tx) => {
      if (await tx.documentCategory.findFirst({ where: { OR: [{ name: b.name }, { code: b.code }] } })) throw badRequest("Category name or code already exists");
      const c = await tx.documentCategory.create({ data: b });
      await logAdmin(tx, "CATEGORY_CREATE", actorOf(user), null, { name: c.name, code: c.code }, clientMeta(req));
      return c;
    }),
    { status: 201 },
  );
});
