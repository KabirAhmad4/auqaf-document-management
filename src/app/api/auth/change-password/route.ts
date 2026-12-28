import { z } from "zod";
import { api, clientMeta, json, unauthorized } from "@/lib/http";
import { getSessionUser } from "@/lib/auth";
import { changeOwnPassword } from "@/server/users";

const schema = z.object({ currentPassword: z.string().min(1).max(200), newPassword: z.string().min(1).max(200) });

export const POST = api(async (req) => {
  const u = await getSessionUser(); // allowed even when a password change is required
  if (!u) throw unauthorized();
  const b = schema.parse(await req.json());
  await changeOwnPassword(u, b.currentPassword, b.newPassword, clientMeta(req));
  return json({ ok: true });
});
