import { api, json } from "@/lib/http";
import { requireApiUser } from "@/lib/auth";
import { adminDashboard, directorDashboard } from "@/server/dashboard";
import { myUploads } from "@/server/documents";

export const GET = api(async () => {
  const user = await requireApiUser();
  if (user.role === "SUPER_ADMIN") return json(await adminDashboard(user));
  if (user.role === "DIRECTOR") return json(await directorDashboard(user));
  return json((await myUploads(user, {})).stats);
});
