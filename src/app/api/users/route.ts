import { api, clientMeta, json } from "@/lib/http";
import { requireApiUser } from "@/lib/auth";
import { createUser, listUsers, userCreateSchema } from "@/server/users";

export const GET = api(async (req) => {
  const user = await requireApiUser("users.manage");
  const sp = new URL(req.url).searchParams;
  return json(await listUsers(user, { q: sp.get("q") ?? undefined, role: sp.get("role") ?? undefined, status: sp.get("status") ?? undefined }));
});

export const POST = api(async (req) => {
  const user = await requireApiUser("users.manage");
  return json(await createUser(user, userCreateSchema.parse(await req.json()), clientMeta(req)), { status: 201 });
});
