import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requirePageUser, rlsCtx } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { withRls } from "@/lib/prisma";
import { getDocument } from "@/server/documents";
import { ApiError } from "@/lib/http";
import { pageMeta } from "@/lib/page-meta";
import { fmtDateTime, fmtPlainDate } from "@/lib/time";
import { fmtBytes } from "@/lib/labels";
import { StatusBadge } from "@/components/StatusBadge";
import { DocumentActions } from "@/components/DocumentActions";

export const dynamic = "force-dynamic";

function Preview({ id, kind, version, filename }: { id: string; kind: string | null; version?: string; filename: string }) {
  const v = version ? `&version=${version}` : "";
  const src = `/api/documents/${id}/file?mode=inline${v}`;
  return (
    <div className="card">
      <div className="page-head" style={{ marginBottom: 10 }}>
        <h2 style={{ margin: 0 }}>Document Preview</h2>
        <div className="actions no-print">
          <a className="btn sm" href={`/api/documents/${id}/file?mode=attachment${v}`}>⬇ Download original</a>
          {kind ? <a className="btn secondary sm" href={src} target="_blank" rel="noopener">⎙ Open for printing</a> : null}
        </div>
      </div>
      {kind === "pdf" ? <iframe className="preview-frame" src={src} title="PDF preview" /> :
        kind === "image" ? <img className="preview-img" src={src} alt={filename} /> :
        kind === "text" ? <iframe className="preview-frame" style={{ height: 400 }} src={src} title="Text preview" /> :
        <div className="alert info">Preview is not available for this file format ({filename}). Use “Download original”.</div>}
    </div>
  );
}

export default async function DocumentDetail({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser();
  if (!can(user.role, "document.viewMetadata")) redirect("/dashboard?denied=1"); // Uploaders can never open documents
  const { id } = await params;
  let data;
  try {
    data = await getDocument(user, id, await pageMeta());
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 403)) notFound();
    throw e;
  }

  if (data.role === "DIRECTOR") {
    const d = data.document;
    const sig = d.signings[0];
    return (
      <>
        <div className="page-head"><div><Link href="/signed" className="small no-print">← Signed documents</Link><h1>{d.title}</h1><div className="mono muted">{d.documentNo}</div></div><StatusBadge status="SIGNED" /></div>
        <div className="grid two" style={{ marginBottom: 16 }}>
          <div className="card"><h2>Document Information</h2>
            <dl className="meta">
              <dt>Document ID</dt><dd className="mono">{d.documentNo}</dd>
              <dt>Category</dt><dd>{d.category?.name ?? "—"}</dd>
              <dt>Reference / Diary No</dt><dd>{d.referenceNo ?? "—"}</dd>
              <dt>Document Date</dt><dd>{fmtPlainDate(d.documentDate)}</dd>
              <dt>Department / Section</dt><dd>{d.department ?? "—"}</dd>
              <dt>Office / Location</dt><dd>{d.officeLocation ?? "—"}</dd>
              <dt>Uploaded By</dt><dd>{d.uploader.fullName} ({d.uploader.designation})</dd>
              <dt>Uploaded (PKT)</dt><dd>{fmtDateTime(d.createdAt)}</dd>
              <dt>Description</dt><dd style={{ whiteSpace: "pre-wrap" }}>{d.description}</dd>
              {data.version ? (<><dt>File</dt><dd>{data.version.originalFilename} · {fmtBytes(data.version.sizeBytes)}</dd></>) : null}
            </dl></div>
          {sig ? (
            <div className="sign-box"><div className="seal">✔ SIGNED BY ZONAL ADMINISTRATOR</div>
              <dl className="meta" style={{ marginTop: 10 }}>
                <dt>Signing official</dt><dd>{sig.signerName}</dd><dt>Designation</dt><dd>{sig.signerDesignation}</dd>
                <dt>Signed on (PKT)</dt><dd>{fmtDateTime(sig.signedAt)}</dd><dt>Document version</dt><dd>v{sig.versionNo}</dd>
                <dt>Approval event ID</dt><dd className="mono">{sig.eventId}</dd>{sig.remarks ? (<><dt>Remarks</dt><dd>{sig.remarks}</dd></>) : null}
              </dl>
              <p className="hint">Authenticated approval event recorded in the system audit trail (not a cryptographic digital signature).</p></div>
          ) : null}
        </div>
        {data.version ? <Preview id={d.id} kind={data.preview} version={data.version.id} filename={data.version.originalFilename} /> : null}
      </>
    );
  }

  // Zonal Administrator
  const d = data.document;
  const categories = await withRls(rlsCtx(user), (tx) => tx.documentCategory.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }));
  const activeSig = d.signings.find((s) => !s.revokedAt);
  return (
    <>
      <div className="page-head"><div><Link href="/documents" className="small no-print">← All documents</Link><h1>{d.title}</h1>
        <div className="mono muted">{d.documentNo} · Submission {d.submissionRef}</div></div>
        <div style={{ textAlign: "right" }}><StatusBadge status={d.deletedAt ? "DELETED" : d.status} />
          {d.status === "SIGNED" ? <div className="small muted" style={{ marginTop: 4 }}>{d.directorVisible ? "Visible to Directors" : "Hidden from Directors"}</div> : null}</div></div>
      {d.deletedAt ? <div className="alert warn">Deleted on {fmtDateTime(d.deletedAt)}. Reason: {d.deleteReason}. This document can be restored.</div> : null}
      {d.status === "REJECTED" && d.rejectionRemarks ? <div className="alert error">Rejected — {d.rejectionRemarks}</div> : null}
      <DocumentActions adminName={user.fullName} adminDesignation={user.designation} categories={categories}
        doc={{ id: d.id, status: d.status, deleted: !!d.deletedAt, directorVisible: d.directorVisible, title: d.title, description: d.description, categoryId: d.categoryId,
          referenceNo: d.referenceNo, documentDate: d.documentDate ? d.documentDate.toISOString().slice(0, 10) : null, department: d.department, officeLocation: d.officeLocation, remarks: d.remarks }} />
      <div className="grid two" style={{ margin: "16px 0" }}>
        <div className="card"><h2>Document Information</h2>
          <dl className="meta">
            <dt>Document ID</dt><dd className="mono">{d.documentNo}</dd>
            <dt>Category</dt><dd>{d.category?.name ?? "—"}</dd>
            <dt>Reference / Diary No</dt><dd>{d.referenceNo ?? "—"}</dd>
            <dt>Document Date</dt><dd>{fmtPlainDate(d.documentDate)}</dd>
            <dt>Department / Section</dt><dd>{d.department ?? "—"}</dd>
            <dt>Office / Location</dt><dd>{d.officeLocation ?? "—"}</dd>
            <dt>Uploaded By</dt><dd>{d.uploader.fullName} — {d.uploader.designation} ({d.uploader.employeeId})</dd>
            <dt>Upload Date &amp; Time</dt><dd>{fmtDateTime(d.createdAt)} PKT</dd>
            <dt>Description</dt><dd style={{ whiteSpace: "pre-wrap" }}>{d.description}</dd>
            <dt>Remarks</dt><dd style={{ whiteSpace: "pre-wrap" }}>{d.remarks ?? "—"}</dd>
            {data.current ? (<><dt>Current file</dt><dd>{data.current.originalFilename} · {fmtBytes(data.current.sizeBytes)} · v{data.current.versionNo}
              <div className="small muted">SHA-256 <span className="mono">{data.current.sha256.slice(0, 24)}…</span> · Malware scan: {data.current.scanStatus === "CLEAN" ? "clean" : "not scanned"}</div></dd></>) : null}
          </dl></div>
        <div className="grid" style={{ alignContent: "start" }}>
          {activeSig ? (
            <div className="sign-box"><div className="seal">✔ SIGNED BY ZONAL ADMINISTRATOR</div>
              <dl className="meta" style={{ marginTop: 10 }}><dt>Official</dt><dd>{activeSig.signerName} — {activeSig.signerDesignation}</dd>
                <dt>Signed (PKT)</dt><dd>{fmtDateTime(activeSig.signedAt)}</dd><dt>Version</dt><dd>v{activeSig.versionNo}</dd><dt>Event ID</dt><dd className="mono">{activeSig.eventId}</dd>
                {activeSig.remarks ? (<><dt>Remarks</dt><dd>{activeSig.remarks}</dd></>) : null}</dl></div>
          ) : null}
          <div className="card"><h2>Approval History</h2>
            <ul className="timeline">
              {d.approvals.length === 0 && d.signings.length === 0 ? <li className="muted">No review actions yet.</li> : null}
              {d.signings.map((s) => <li key={s.id}><strong>Signed</strong> by {s.signerName} — {fmtDateTime(s.signedAt)} <span className="mono small">{s.eventId}</span>{s.revokedAt ? <div className="small" style={{ color: "var(--red)" }}>Revoked {fmtDateTime(s.revokedAt)}: {s.revokedReason}</div> : null}</li>)}
              {d.approvals.map((a) => <li key={a.id}><strong>{a.action.replace("_", " ")}</strong> by {a.actor.fullName} — {fmtDateTime(a.createdAt)}{a.remarks ? <div className="small muted">{a.remarks}</div> : null}</li>)}
            </ul></div>
        </div>
      </div>
      {data.current ? <Preview id={d.id} kind={data.preview} filename={data.current.originalFilename} /> : null}
      <div className="card" style={{ marginTop: 16 }}><h2>Version History</h2>
        <div className="table-wrap"><table><thead><tr><th>Version</th><th>Original filename</th><th>Size</th><th>Uploaded by</th><th>Date (PKT)</th><th>Reason</th><th></th></tr></thead><tbody>
          {d.versions.map((v) => (<tr key={v.id}><td>v{v.versionNo}{v.id === d.currentVersionId ? <span className="badge b-APPROVED" style={{ marginLeft: 6 }}>current</span> : null}{v.id === d.signedVersionId ? <span className="badge b-SIGNED" style={{ marginLeft: 6 }}>signed</span> : null}</td>
            <td>{v.originalFilename}</td><td>{fmtBytes(v.sizeBytes)}</td><td>{v.uploadedBy.fullName}</td><td>{fmtDateTime(v.createdAt)}</td><td>{v.replaceReason ?? "Original upload"}</td>
            <td><a className="btn secondary sm" href={`/api/documents/${d.id}/file?mode=attachment&version=${v.id}`}>Download</a></td></tr>))}
        </tbody></table></div></div>
      <div className="card" style={{ marginTop: 16 }}><h2>Document Audit Trail</h2>
        <div className="table-wrap"><table><thead><tr><th>Date (PKT)</th><th>Action</th><th>By</th><th>IP</th><th>Details</th></tr></thead><tbody>
          {data.audit.map((a) => <tr key={String(a.id)}><td>{fmtDateTime(a.createdAt)}</td><td>{a.action.replaceAll("_", " ")}</td><td>{a.actorName ?? "System"}</td><td className="mono small">{a.ip ?? ""}</td><td className="small mono">{a.details ? JSON.stringify(a.details).slice(0, 200) : ""}</td></tr>)}
        </tbody></table></div></div>
    </>
  );
}
