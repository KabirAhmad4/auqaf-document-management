import { fmtDateTime } from "@/lib/time";
import { StatusBadge } from "./StatusBadge";

/** Uploader view: no links, no previews, no file data — by design. */
export function UploaderTable({ items }: { items: { documentNo: string; submissionRef: string; title: string; createdAt: Date; status: string; rejectionRemarks: string | null; category: string | null }[] }) {
  return (
    <div className="table-wrap"><table><thead><tr><th>Document ID</th><th>Submission Ref</th><th>Title</th><th>Uploaded (PKT)</th><th>Status</th></tr></thead><tbody>
      {items.length === 0 ? <tr><td colSpan={5} className="empty">You have not uploaded any documents yet.</td></tr> : items.map((r) => (
        <tr key={r.documentNo}><td className="mono">{r.documentNo}</td><td className="mono">{r.submissionRef}</td><td>{r.title}{r.category ? <div className="muted small">{r.category}</div> : null}</td>
          <td>{fmtDateTime(r.createdAt)}</td><td><StatusBadge status={r.status} />{r.rejectionRemarks ? <div className="small" style={{ color: "var(--red)", marginTop: 4 }}>Remarks: {r.rejectionRemarks}</div> : null}</td></tr>))}
    </tbody></table></div>
  );
}
