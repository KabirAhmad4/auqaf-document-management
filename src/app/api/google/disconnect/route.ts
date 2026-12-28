import { api, clientMeta, json } from "@/lib/http";
import { requireApiUser, actorOf } from "@/lib/auth";
import { withSystem } from "@/lib/prisma";
import { logAdmin } from "@/lib/audit";
import { disconnect } from "@/lib/gdrive";

export const POST = api(async (req) => {
  const user = await requireApiUser("settings.manage");
  await disconnect();
  await withSystem((tx) => logAdmin(tx, "SETTINGS_UPDATE", actorOf(user), null, { googleDrive: "disconnected" }, clientMeta(req)));
  return json({ ok: true });
});
