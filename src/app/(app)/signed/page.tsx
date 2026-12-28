import { requirePageUser } from "@/lib/auth";
import { parseQuery } from "@/server/schemas";
import { DocumentList } from "@/components/DocumentList";

export const dynamic = "force-dynamic";

export default async function SignedPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requirePageUser("document.listSigned");
  const raw = await searchParams;
  const { status: _ignored, ...q } = parseQuery(raw);
  return (
    <>
      <div className="page-head"><div><h1>Signed Documents</h1><div className="muted">Documents approved and marked as signed by the Zonal Administrator.</div></div></div>
      <DocumentList user={user} query={q} base="/signed" raw={raw} forceSigned />
    </>
  );
}
