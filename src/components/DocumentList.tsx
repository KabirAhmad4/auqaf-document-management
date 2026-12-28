import Link from "next/link";
import type { SessionUser } from "@/lib/auth";
import { rlsCtx } from "@/lib/auth";
import { withRls } from "@/lib/prisma";
import { listDocuments, type DocQuery } from "@/server/documents";
import { fmtDateTime } from "@/lib/time";
import { StatusBadge } from "./StatusBadge";
import { Pagination } from "./Pagination";

export async function DocumentList({ user, query, base, raw, forceSigned }: { user: SessionUser; query: DocQuery; base: string; raw: Record<string, string>; forceSigned?: boolean }) {
  const q = forceSigned ? { ...query, status: "SIGNED" as const } : query;
  const [data, opts] = await Promise.all([
    listDocuments(user, q),
    withRls(rlsCtx(user), async (tx) => ({
      categories: await tx.documentCategory.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
      uploaders: await tx.user.findMany({ where: { documents: { some: {} } }, orderBy: { fullName: "asc" }, select: { id: true, fullName: true } }),
    })),
  ]);
  const isAdmin = user.role === "SUPER_ADMIN";
  const exportQs = new URLSearchParams(Object.entries(raw).filter(([k, v]) => v && k !== "page")).toString();
  return (
    <>
      <form className="card filters no-print" method="get" action={base} style={{ marginBottom: 14 }}>
        <div style={{ gridColumn: "span 2" }}><label>Search</label><input type="search" name="q" defaultValue={raw.q} placeholder="Title, Document ID, Reference No, description, uploader" /></div>
        {!forceSigned && isAdmin ? (
          <div><label>Status</label><select name="status" defaultValue={raw.status ?? ""}>
            <option value="">All (active)</option><option value="PENDING_REVIEW">Pending Review</option><option value="UNDER_REVIEW">Under Review</option>
            <option value="APPROVED">Approved</option><option value="SIGNED">Signed</option><option value="REJECTED">Rejected</option><option value="ARCHIVED">Archived</option>
            <option value="DELETED">Deleted (recoverable)</option></select></div>
        ) : null}
        <div><label>Category</label><select name="categoryId" defaultValue={raw.categoryId ?? ""}><option value="">All</option>{opts.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
        <div><label>Uploader</label><select name="uploaderId" defaultValue={raw.uploaderId ?? ""}><option value="">All</option>{opts.uploaders.map((u) => <option key={u.id} value={u.id}>{u.fullName}</option>)}</select></div>
        <div><label>From</label><input type="date" name="from" defaultValue={raw.from} /></div>
        <div><label>To</label><input type="date" name="to" defaultValue={raw.to} /></div>
        <div><label>Month</label><input type="month" name="month" defaultValue={raw.month} /></div>
        <div><label>Year</label><input type="number" name="year" min={2000} max={2100} defaultValue={raw.year} /></div>
        <div><label>Sort</label><select name="sort" defaultValue={raw.sort ?? "createdAt"}><option value="createdAt">Upload date</option><option value="title">Title</option><option value="documentNo">Document ID</option></select></div>
        <div><label>Order</label><select name="dir" defaultValue={raw.dir ?? "desc"}><option value="desc">Newest first / Z–A</option><option value="asc">Oldest first / A–Z</option></select></div>
        <div className="actions"><button className="btn">Apply</button><Link className="btn secondary" href={base}>Reset</Link></div>
        {isAdmin ? (
          <div className="actions" style={{ gridColumn: "1 / -1", justifyContent: "flex-end" }}>
            <a className="btn secondary sm" href={`/api/reports/export?format=xlsx&${forceSigned ? "status=SIGNED&" : ""}${exportQs}`}>⬇ Export Excel</a>
            <a className="btn secondary sm" href={`/api/reports/export?format=pdf&${forceSigned ? "status=SIGNED&" : ""}${exportQs}`}>⬇ Export PDF</a>
          </div>
        ) : null}
      </form>
      <div className="card">
        <div className="table-wrap"><table>
          <thead><tr><th>Document ID</th><th>Title</th><th>Category</th><th>Reference No</th><th>Uploaded by</th><th>Uploaded (PKT)</th>{forceSigned || !isAdmin ? <th>Signed (PKT)</th> : null}<th>Status</th></tr></thead>
          <tbody>
            {data.items.length === 0 ? <tr><td colSpan={8} className="empty">No documents match your criteria.</td></tr> : data.items.map((d) => (
              <tr key={d.id}>
                <td className="mono">{d.documentNo}</td>
                <td><Link href={`/documents/${d.id}`}>{d.title}</Link>{d.description ? <div className="muted small">{d.description.slice(0, 90)}{d.description.length > 90 ? "…" : ""}</div> : null}</td>
                <td>{d.category?.name ?? "—"}</td>
                <td>{d.referenceNo ?? "—"}</td>
                <td>{d.uploader.fullName}<div className="muted small">{d.uploader.designation}</div></td>
                <td>{fmtDateTime(d.createdAt)}</td>
                {forceSigned || !isAdmin ? <td>{fmtDateTime(d.signedAt)}</td> : null}
                <td><StatusBadge status={d.deletedAt ? "DELETED" : d.status} />{isAdmin && d.status === "SIGNED" && d.directorVisible === false ? <div className="small muted">Hidden from Directors</div> : null}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
        <Pagination page={data.page} pages={data.pages} total={data.total} base={base} params={raw} />
      </div>
    </>
  );
}
