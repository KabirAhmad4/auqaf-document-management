import { z } from "zod";
import { api, clientMeta, json } from "@/lib/http";
import { requireApiUser } from "@/lib/auth";
import { replaceFile } from "@/server/documents";
import { clearStaged, takeStaged } from "@/server/uploads";

export const runtime = "nodejs";
export const maxDuration = 60;
type Ctx = { params: Promise<{ id: string }> };

const schema = z.object({ stageId: z.string().uuid(), reason: z.string().max(1000) });

export const POST = api<Ctx>(async (req, { params }) => {
  const user = await requireApiUser("document.replace");
  const b = schema.parse(await req.json());
  const [file] = await takeStaged(user, [b.stageId]);
  const r = await replaceFile(user, (await params).id, file, b.reason, clientMeta(req));
  await clearStaged([b.stageId]);
  return json(r);
});
