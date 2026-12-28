import { api, clientMeta, json } from "@/lib/http";
import { requireApiUser } from "@/lib/auth";
import { updateUser, userUpdateSchema } from "@/server/users";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = api<Ctx>(async (req, { params }) => {
  const user = await requireApiUser("users.manage");
  return json(await updateUser(user, (await params).id, userUpdateSchema.parse(await req.json()), clientMeta(req)));
});
