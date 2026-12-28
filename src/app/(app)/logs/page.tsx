import Link from "next/link";
import { requirePageUser } from "@/lib/auth";
import { queryAudit } from "@/server/audit";
import { fmtDateTime } from "@/lib/time";
import { Pagination } from "@/components/Pagination";

export const dynamic = "force-dynamic";

const DOC_ACTIONS = ["UPLOAD", "VIEW_METADATA", "PREVIEW", "DOWNLOAD", "EDIT_METADATA", "REPLACE_FILE", "UNDER_REVIEW", "APPROVE", "SIGN", "REVOKE_SIGNATURE", "REJECT", "DELETE", "RESTORE", "ARCHIVE", "UNARCHIVE", "VISIBILITY_CHANGE", "UPLOAD_REJECTED_MALWARE", "FILE_ACCESS_DENIED"];
const ADMIN_ACTIONS = ["LOGIN", "LOGIN_FAILED", "LOGIN_LOCKED", "LOGOUT", "SESSION_EXPIRED", "PASSWORD_CHANGED", "PASSWORD_REQUESTED", "PASSWORD_REQUEST_DISMISSED", "PASSWORD_SET_BY_ADMIN", "USER_CREATE", "USER_UPDATE", "USER_ACTIVATE", "USER_DEACTIVATE", "USER_UNLOCK", "ROLE_CHANGE", "SETTINGS_UPDATE", "CATEGORY_CREATE", "CATEGORY_UPDATE", "EXPORT_EXCEL", "EXPORT_PDF"];

export default async function LogsPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requirePageUser("audit.view");
  const sp = await searchParams;
  const data = await queryAudit(user, sp);
  const kind = data.kind;
  return (
    <>
      <div className="page-head"><div><h1>Activity Logs &amp; Audit Trail</h1><div className="muted">Append-only records. They cannot be edited or deleted by any user, including the Zonal Administrator.</div></div></div>
      <div className="actions" style={{ marginBottom: 12 }}>
        <Link className={`btn sm ${kind === "document" ? "" : "secondary"}`} href="/logs?kind=document">Document Audit</Link>
        <Link className={`btn sm ${kind === "admin" ? "" : "secondary"}`} href="/logs?kind=admin">Administrative Audit</Link>
      </div>
      <form className="card filters" method="get" style={{ marginBottom: 14 }}>
        <input type="hidden" name="kind" value={kind} />
        <div><label>Action</label><select name="action" defaultValue={sp.action ?? ""}><option value="">All</option>{(kind === "admin" ? ADMIN_ACTIONS : DOC_ACTIONS).map((a) => <option key={a} value={a}>{a.replaceAll("_", " ")}</option>)}</select></div>
        <div><label>User</label><input type="text" name="actor" defaultValue={sp.actor} /></div>
        <div><label>From</label><input type="date" name="from" defaultValue={sp.from} /></div>
        <div><label>To</label><input type="date" name="to" defaultValue={sp.to} /></div>
        <div className="actions"><button className="btn">Filter</button><Link className="btn secondary" href={`/logs?kind=${kind}`}>Reset</Link></div>
      </form>
      <div className="card"><div className="table-wrap"><table>
        <thead><tr><th>#</th><th>Date &amp; time (PKT)</th><th>Action</th><th>Performed by</th>{kind === "document" ? <th>Document</th> : <th>Target user</th>}<th>IP address</th><th>Details</th></tr></thead>
        <tbody>{data.rows.length === 0 ? <tr><td colSpan={7} className="empty">No records.</td></tr> : data.rows.map((r) => (
          <tr key={r.id}><td className="mono small">{r.id}</td><td>{fmtDateTime(r.createdAt)}</td><td><strong>{r.action.replaceAll("_", " ")}</strong></td><td>{r.actorName ?? "System / anonymous"}</td>
            {kind === "document" ? <td>{"documentId" in r && r.documentId ? <Link href={`/documents/${r.documentId}`} className="mono">{("documentNo" in r && r.documentNo) || "view"}</Link> : "—"}</td>
              : <td className="mono small">{"targetUserId" in r ? (r.targetUserId ?? "—").slice(0, 8) : "—"}</td>}
            <td className="mono small">{r.ip ?? ""}</td><td className="mono small" style={{ maxWidth: 380, wordBreak: "break-word" }}>{r.details ? JSON.stringify(r.details).slice(0, 300) : ""}</td></tr>))}</tbody>
      </table></div>
        <Pagination page={data.page} pages={data.pages} total={data.total} base="/logs" params={sp} /></div>
    </>
  );
}
