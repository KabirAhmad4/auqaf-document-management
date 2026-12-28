import { requirePageUser, rlsCtx } from "@/lib/auth";
import { withRls } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function ReportsPage() {
  const user = await requirePageUser("reports.view");
  const { categories, uploaders } = await withRls(rlsCtx(user), async (tx) => ({
    categories: await tx.documentCategory.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    uploaders: await tx.user.findMany({ where: { documents: { some: {} } }, orderBy: { fullName: "asc" }, select: { id: true, fullName: true } }),
  }));
  return (
    <>
      <div className="page-head"><div><h1>Reports &amp; Document Registers</h1><div className="muted">Generate official document registers in Excel or PDF. Every export is audited.</div></div></div>
      <form className="card" method="get" action="/api/reports/export">
        <div className="form-grid">
          <div><label>Format</label><select name="format" defaultValue="xlsx"><option value="xlsx">Excel (.xlsx)</option><option value="pdf">PDF</option></select></div>
          <div><label>Status</label><select name="status" defaultValue=""><option value="">All active</option><option value="PENDING_REVIEW">Pending Review</option><option value="UNDER_REVIEW">Under Review</option><option value="APPROVED">Approved</option><option value="SIGNED">Signed</option><option value="REJECTED">Rejected</option><option value="ARCHIVED">Archived</option><option value="DELETED">Deleted</option></select></div>
          <div><label>Category</label><select name="categoryId" defaultValue=""><option value="">All</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
          <div><label>Uploader</label><select name="uploaderId" defaultValue=""><option value="">All</option>{uploaders.map((u) => <option key={u.id} value={u.id}>{u.fullName}</option>)}</select></div>
          <div><label>From</label><input type="date" name="from" /></div>
          <div><label>To</label><input type="date" name="to" /></div>
          <div><label>Month</label><input type="month" name="month" /></div>
          <div><label>Year</label><input type="number" name="year" min={2000} max={2100} /></div>
          <div className="full"><label>Keyword</label><input type="search" name="q" placeholder="Optional" /></div>
        </div>
        <div className="actions" style={{ marginTop: 16 }}><button className="btn">⬇ Generate Register</button></div>
      </form>
    </>
  );
}
