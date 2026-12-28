import { z } from "zod";
import { api, clientMeta, json } from "@/lib/http";
import { requestPassword } from "@/server/users";

const schema = z.object({ username: z.string().trim().min(1).max(60) });

/** Notifies the Zonal Administrator. The reply is the same whether or not the username exists. */
export const POST = api(async (req) => {
  const b = schema.parse(await req.json());
  await requestPassword(b.username, clientMeta(req));
  return json({ ok: true });
});
