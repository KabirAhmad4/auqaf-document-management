import { z } from "zod";
import { api, clientMeta, json } from "@/lib/http";
import { requireApiUser } from "@/lib/auth";
import { dismissPasswordRequest, listPasswordRequests } from "@/server/users";

export const GET = api(async () => json(await listPasswordRequests(await requireApiUser("users.manage"))));

const schema = z.object({ userId: z.string().uuid() });
/** Dismisses a request without changing the password. */
export const POST = api(async (req) => {
  const user = await requireApiUser("users.manage");
  await dismissPasswordRequest(user, schema.parse(await req.json()).userId, clientMeta(req));
  return json({ ok: true });
});
