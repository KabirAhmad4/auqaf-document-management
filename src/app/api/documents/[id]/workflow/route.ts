import { api, clientMeta, json } from "@/lib/http";
import { requireApiUser } from "@/lib/auth";
import { applyWorkflow, type WorkflowAction } from "@/server/documents";
import { workflowSchema } from "@/server/schemas";

type Ctx = { params: Promise<{ id: string }> };

/** Review / approve / reject / sign / archive / visibility / soft-delete / restore — Zonal Administrator only. */
export const POST = api<Ctx>(async (req, { params }) => {
  const user = await requireApiUser("document.review");
  const w = workflowSchema.parse(await req.json()) as WorkflowAction;
  return json(await applyWorkflow(user, (await params).id, w, clientMeta(req)));
});
