import { z } from "zod";
import { api, clientMeta, json } from "@/lib/http";
import { requireApiUser } from "@/lib/auth";
import { listDocuments, uploadDocuments } from "@/server/documents";
import { clearStaged, takeStaged } from "@/server/uploads";
import { parseQuery, uploadFieldsSchema } from "@/server/schemas";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Search/list — Zonal Administrator (all) and Directors (signed only). Uploaders: 403. */
export const GET = api(async (req) => {
  const user = await requireApiUser();
  const q = parseQuery(new URL(req.url).searchParams);
  return json(await listDocuments(user, q));
});

const bodySchema = uploadFieldsSchema.extend({ stageIds: z.array(z.string().uuid()).min(1).max(50) });

/** Step 3 of an upload: submit metadata + the staged files as one submission. */
export const POST = api(async (req) => {
  const user = await requireApiUser("document.upload");
  const { stageIds, ...fields } = bodySchema.parse(await req.json());
  // NOTE: uploader name, timestamps and IDs are never read from the request.
  const files = await takeStaged(user, stageIds);
  const result = await uploadDocuments(user, clientMeta(req), fields, files);
  await clearStaged(stageIds);
  return json(result, { status: 201 });
});
