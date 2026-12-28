import { api, json, badRequest } from "@/lib/http";
import { requireApiUser } from "@/lib/auth";
import { putChunk } from "@/server/uploads";
import { isUuid } from "@/server/documents";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

/** Step 2: send one chunk (raw bytes, ?index=n). */
export const PUT = api<Ctx>(async (req, { params }) => {
  const user = await requireApiUser();
  const id = (await params).id;
  if (!isUuid(id)) throw badRequest("Invalid upload id");
  const index = Number(new URL(req.url).searchParams.get("index"));
  const buf = Buffer.from(await req.arrayBuffer());
  return json(await putChunk(user, id, index, buf));
});
