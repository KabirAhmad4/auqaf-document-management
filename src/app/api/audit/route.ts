import { api, json } from "@/lib/http";
import { requireApiUser } from "@/lib/auth";
import { queryAudit } from "@/server/audit";

/** Read-only. There is no endpoint that modifies or deletes audit records. */
export const GET = api(async (req) => {
  const user = await requireApiUser("audit.view");
  const sp = new URL(req.url).searchParams;
  return json(await queryAudit(user, Object.fromEntries(sp.entries())));
});
