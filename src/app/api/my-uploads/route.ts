import { api, json } from "@/lib/http";
import { requireApiUser } from "@/lib/auth";
import { myUploads } from "@/server/documents";

/** Always the AUTHENTICATED user's own uploads. Any userId parameter is ignored by design. */
export const GET = api(async (req) => {
  const user = await requireApiUser("uploads.own");
  const sp = new URL(req.url).searchParams;
  return json(await myUploads(user, { page: Number(sp.get("page")) || 1, status: sp.get("status") ?? undefined }));
});
