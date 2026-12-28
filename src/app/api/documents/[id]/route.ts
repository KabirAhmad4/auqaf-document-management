import { api, clientMeta, json } from "@/lib/http";
import { requireApiUser } from "@/lib/auth";
import { getDocument, updateMetadata } from "@/server/documents";
import { metadataSchema } from "@/server/schemas";

type Ctx = { params: Promise<{ id: string }> };

export const GET = api<Ctx>(async (req, { params }) => {
  const user = await requireApiUser("document.viewMetadata");
  return json(await getDocument(user, (await params).id, clientMeta(req)));
});

export const PATCH = api<Ctx>(async (req, { params }) => {
  const user = await requireApiUser("document.edit");
  const data = metadataSchema.parse(await req.json());
  return json(await updateMetadata(user, (await params).id, data, clientMeta(req)));
});
