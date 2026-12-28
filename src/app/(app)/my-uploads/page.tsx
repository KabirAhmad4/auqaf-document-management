import Link from "next/link";
import { requirePageUser } from "@/lib/auth";
import { myUploads } from "@/server/documents";
import { Pagination } from "@/components/Pagination";
import { UploaderTable } from "@/components/UploaderTable";

export const dynamic = "force-dynamic";

export default async function MyUploads({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requirePageUser("uploads.own");
  const sp = await searchParams;
  const data = await myUploads(user, { page: Number(sp.page) || 1, status: sp.status });
  const tabs = [["", "All"], ["pending", "Pending"], ["approved", "Approved"], ["rejected", "Rejected"]];
  return (
    <>
      <div className="page-head"><div><h1>My Upload History</h1><div className="muted">Only documents you uploaded are listed. Files cannot be opened from this account.</div></div>
        <Link className="btn gold" href="/upload">⇪ Upload New Document</Link></div>
      <div className="actions" style={{ marginBottom: 12 }}>
        {tabs.map(([k, l]) => <Link key={k} href={k ? `/my-uploads?status=${k}` : "/my-uploads"} className={`btn sm ${(sp.status ?? "") === k ? "" : "secondary"}`}>{l}</Link>)}
      </div>
      <div className="card"><UploaderTable items={data.items} />
        <Pagination page={data.page} pages={data.pages} total={data.total} base="/my-uploads" params={{ status: sp.status }} /></div>
    </>
  );
}
