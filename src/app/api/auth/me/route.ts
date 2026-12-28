import { api, json, unauthorized } from "@/lib/http";
import { getSessionUser } from "@/lib/auth";

/**
 * Lets the login page notice an existing session. Needed when the site is opened from
 * a link in another app: browsers withhold a SameSite=Strict cookie on that first visit.
 */
export const GET = api(async () => {
  if (!(await getSessionUser())) throw unauthorized();
  return json({ ok: true });
});
