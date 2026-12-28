import Link from "next/link";
import { requirePageUser } from "@/lib/auth";
import { adminDashboard, directorDashboard } from "@/server/dashboard";
import { myUploads } from "@/server/documents";
import { fmtDateTime } from "@/lib/time";
import { StatusBadge } from "@/components/StatusBadge";
import { MonthlyBar, CategoryPie } from "@/components/Charts";
import { UploaderTable } from "@/components/UploaderTable";
import { listPasswordRequests } from "@/server/users";
import { PasswordRequests } from "@/components/PasswordRequests";
import { getDict } from "@/lib/i18n";

export const dynamic = "force-dynamic";

function Stat({ label, value, href, tone }: { label: string; value: number; href?: string; tone?: string }) {
  const inner = (<><div className="label">{label}</div><div className="value">{value.toLocaleString()}</div></>);
  return href ? <Link href={href} className={`stat ${tone ?? ""}`}>{inner}</Link> : <div className={`stat ${tone ?? ""}`}>{inner}</div>;
}

export default async function Dashboard({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requirePageUser();
  const sp = await searchParams;
  const t = await getDict();
  const denied = sp.denied ? <div className="alert error">Access denied: you do not have permission to open that page.</div> : null;

  if (user.role === "SUPER_ADMIN") {
    const [d, requests] = await Promise.all([adminDashboard(user), listPasswordRequests(user)]);
    const s = d.stats;
    const now = new Date(Date.now() + 5 * 3600_000).toISOString();
    return (
      <>
        {denied}
        <div className="page-head"><div><h1>{t["dash.admin"]}</h1><div className="muted">Complete overview of all documents, users and activity.</div></div>
          <div className="actions"><Link className="btn gold" href="/documents?status=PENDING_REVIEW">Review Pending ({s.pending})</Link><Link className="btn secondary" href="/upload">Upload</Link></div></div>
        <PasswordRequests items={requests.map((r) => ({ userId: r.userId, fullName: r.fullName, username: r.username, designation: r.designation, when: fmtDateTime(r.createdAt) }))} />
        <div className="grid stats">
          <Stat label="Total Documents" value={s.total} href="/documents" />
          <Stat label="Signed Documents" value={s.signed} href="/documents?status=SIGNED" tone="gold" />
          <Stat label="Pending Review" value={s.pending} href="/documents?status=PENDING_REVIEW" tone="warn" />
          <Stat label="Under Review" value={s.underReview} href="/documents?status=UNDER_REVIEW" tone="warn" />
          <Stat label="Approved (awaiting signature)" value={s.approved} href="/documents?status=APPROVED" />
          <Stat label="Rejected" value={s.rejected} href="/documents?status=REJECTED" tone="bad" />
          <Stat label="Uploaded Today" value={s.today} href={`/documents?from=${now.slice(0, 10)}&to=${now.slice(0, 10)}`} />
          <Stat label="Uploaded This Month" value={s.month} href={`/documents?month=${now.slice(0, 7)}`} />
          <Stat label="Total Users" value={s.totalUsers} href="/users" />
          <Stat label="Managers" value={s.managers} href="/users?role=UPLOADER" />
          <Stat label="Staff" value={s.staff} href="/users?role=UPLOADER" />
          <Stat label="Directorial Viewers" value={s.directors} href="/users?role=DIRECTOR" />
        </div>
        <div className="grid two" style={{ marginBottom: 16 }}>
          <div className="card"><h2>Monthly Uploads (last 12 months)</h2><MonthlyBar data={d.monthly} /></div>
          <div className="card"><h2>Documents by Category</h2><CategoryPie data={d.byCategory} /></div>
        </div>
        <div className="grid two">
          <div className="card"><h2>Pending Approvals</h2>
            <DocTable rows={d.pendingList.map((r) => ({ ...r, by: r.uploader.fullName }))} empty="No documents awaiting review." /></div>
          <div className="card"><h2>Recent Uploads</h2>
            <DocTable rows={d.recentUploads.map((r) => ({ ...r, by: r.uploader.fullName }))} empty="No uploads yet." /></div>
          <div className="card"><h2>Recently Signed</h2>
            <div className="table-wrap"><table><thead><tr><th>Document</th><th>Signed (PKT)</th><th>Event ID</th></tr></thead><tbody>
              {d.recentSigned.length === 0 ? <tr><td colSpan={3} className="empty">None yet.</td></tr> : d.recentSigned.map((r) => (
                <tr key={r.eventId}><td><Link href={`/documents/${r.document.id}`}>{r.document.title}</Link><div className="muted small mono">{r.document.documentNo}</div></td><td>{fmtDateTime(r.signedAt)}</td><td className="mono">{r.eventId}</td></tr>))}
            </tbody></table></div></div>
          <div className="card"><h2>Recent Activity</h2>
            <ul className="timeline">{d.activity.length === 0 ? <li className="muted">No activity.</li> : d.activity.map((a) => (
              <li key={a.id}><strong>{a.action.replaceAll("_", " ")}</strong> by {a.actorName ?? "System"} <span className="muted">— {fmtDateTime(a.createdAt)}</span>
                {a.documentId ? <> · <Link href={`/documents/${a.documentId}`}>view</Link></> : null}</li>))}</ul>
            <p><Link href="/logs">View full activity log →</Link></p></div>
        </div>
      </>
    );
  }

  if (user.role === "DIRECTOR") {
    const d = await directorDashboard(user);
    return (
      <>
        {denied}
        <div className="page-head"><div><h1>{t["dash.director"]}</h1><div className="muted">Documents approved and signed by the Zonal Administrator.</div></div>
          <form action="/signed" className="actions"><input type="search" name="q" placeholder="Search signed documents…" style={{ minWidth: 260 }} /><button className="btn">Search</button></form></div>
        <div className="grid stats"><Stat label="Total Signed Documents" value={d.total} href="/signed" tone="gold" />
          {d.byCategory.slice(0, 5).map((c) => <Stat key={c.name} label={c.name} value={c.count} href={c.categoryId ? `/signed?categoryId=${c.categoryId}` : "/signed"} />)}</div>
        <div className="grid two" style={{ marginBottom: 16 }}>
          <div className="card"><h2>Documents Signed by Month</h2><MonthlyBar data={d.monthly} label="Signed" /></div>
          <div className="card"><h2>Document Categories</h2><CategoryPie data={d.byCategory} /></div>
        </div>
        <div className="card"><h2>Recently Signed Documents</h2>
          <div className="table-wrap"><table><thead><tr><th>Document ID</th><th>Title</th><th>Category</th><th>Signed by</th><th>Signed (PKT)</th></tr></thead><tbody>
            {d.recent.length === 0 ? <tr><td colSpan={5} className="empty">No signed documents yet.</td></tr> : d.recent.map((r) => (
              <tr key={r.document.id}><td className="mono">{r.document.documentNo}</td><td><Link href={`/documents/${r.document.id}`}>{r.document.title}</Link></td><td>{r.document.category?.name ?? "—"}</td><td>{r.signerName}</td><td>{fmtDateTime(r.signedAt)}</td></tr>))}
          </tbody></table></div></div>
      </>
    );
  }

  // UPLOADER — only own counts
  const m = await myUploads(user, {});
  return (
    <>
      {denied}
      <div className="page-head"><div><h1>{t["dash.uploader"]}</h1><div className="muted">Upload documents for the Zonal Administrator and track your submissions.</div></div>
        <Link className="btn gold" href="/upload">⇪ Upload New Document</Link></div>
      <div className="grid stats">
        <Stat label="My Total Uploads" value={m.stats.total} href="/my-uploads" />
        <Stat label="Successfully Submitted" value={m.stats.submitted} href="/my-uploads" />
        <Stat label="Pending Review" value={m.stats.pending} href="/my-uploads?status=pending" tone="warn" />
        <Stat label="Approved" value={m.stats.approved} href="/my-uploads?status=approved" tone="gold" />
        <Stat label="Rejected" value={m.stats.rejected} href="/my-uploads?status=rejected" tone="bad" />
      </div>
      <div className="card"><h2>My Recent Submissions</h2><UploaderTable items={m.items.slice(0, 10)} /><p><Link href="/my-uploads">View full history →</Link></p></div>
    </>
  );
}

function DocTable({ rows, empty }: { rows: { id: string; documentNo: string; title: string; status: string; createdAt: Date; by: string }[]; empty: string }) {
  return (
    <div className="table-wrap"><table><thead><tr><th>Document</th><th>Uploaded by</th><th>Date (PKT)</th><th>Status</th></tr></thead><tbody>
      {rows.length === 0 ? <tr><td colSpan={4} className="empty">{empty}</td></tr> : rows.map((r) => (
        <tr key={r.id}><td><Link href={`/documents/${r.id}`}>{r.title}</Link><div className="muted small mono">{r.documentNo}</div></td><td>{r.by}</td><td>{fmtDateTime(r.createdAt)}</td><td><StatusBadge status={r.status} /></td></tr>))}
    </tbody></table></div>
  );
}

