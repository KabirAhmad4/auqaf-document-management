import { requirePageUser } from "@/lib/auth";
import { parseQuery } from "@/server/schemas";
import { DocumentList } from "@/components/DocumentList";
import { STATUS_LABELS } from "@/lib/labels";

export const dynamic = "force-dynamic";

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requirePageUser("document.listAll");
  const raw = await searchParams;
  const q = parseQuery(raw);
  const title = q.status ? (q.status === "PENDING_REVIEW" ? "Pending Approvals" : STATUS_LABELS[q.status]) : "All Documents";
  return (
    <>
      <div className="page-head"><div><h1>{title}</h1><div className="muted">Search, filter and manage every document in the system.</div></div></div>
      <DocumentList user={user} query={q} base="/documents" raw={raw} />
    </>
  );
}
