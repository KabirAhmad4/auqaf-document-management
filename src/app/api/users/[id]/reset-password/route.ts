import { z } from "zod";
import { api, clientMeta, json } from "@/lib/http";
import { requireApiUser } from "@/lib/auth";
import { setUserPassword } from "@/server/users";

type Ctx = { params: Promise<{ id: string }> };
const schema = z.object({ password: z.string().min(1).max(128) });

/** Zonal Administrator gives a user a new password. */
export const POST = api<Ctx>(async (req, { params }) => {
  const user = await requireApiUser("users.manage");
  await setUserPassword(user, z.string().uuid().parse((await params).id), schema.parse(await req.json()).password, clientMeta(req));
  return json({ ok: true });
});
