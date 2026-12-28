"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, uploadInChunks } from "./client-api";

type Doc = {
  id: string; status: string; deleted: boolean; directorVisible: boolean;
  title: string; description: string; categoryId: string | null; referenceNo: string | null; documentDate: string | null;
  department: string | null; officeLocation: string | null; remarks: string | null;
};
type Modal = null | "REJECT" | "SIGN" | "APPROVE" | "UNDER_REVIEW" | "REVOKE_SIGNATURE" | "ARCHIVE" | "DELETE" | "RESTORE" | "EDIT" | "REPLACE";

export function DocumentActions({ doc, categories, adminName, adminDesignation }: { doc: Doc; categories: { id: string; name: string }[]; adminName: string; adminDesignation: string }) {
  const router = useRouter();
  const [modal, setModal] = useState<Modal>(null);
  const [remarks, setRemarks] = useState("");
  const [designation, setDesignation] = useState(adminDesignation);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [edit, setEdit] = useState(doc);
  const [file, setFile] = useState<File | null>(null);

  const close = () => { setModal(null); setRemarks(""); setErr(null); };
  const run = async (body: Record<string, unknown>, success: string) => {
    setBusy(true); setErr(null);
    try {
      await apiFetch(`/api/documents/${doc.id}/workflow`, { body });
      setOk(success); close(); router.refresh();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const saveEdit = async () => {
    setBusy(true); setErr(null);
    try {
      await apiFetch(`/api/documents/${doc.id}`, { method: "PATCH", body: {
        title: edit.title, description: edit.description, categoryId: edit.categoryId || null, referenceNo: edit.referenceNo,
        documentDate: edit.documentDate || null, department: edit.department, officeLocation: edit.officeLocation, remarks: edit.remarks } });
      setOk("Metadata updated."); close(); router.refresh();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const replace = async () => {
    if (!file) return setErr("Choose a file");
    setBusy(true); setErr(null);
    let d: { versionNo: number; signatureRevoked: boolean };
    try {
      const stageId = await uploadInChunks(file, () => {});
      d = await apiFetch(`/api/documents/${doc.id}/replace`, { body: { stageId, reason: remarks } });
    } catch (e) { setBusy(false); return setErr((e as Error).message); }
    setBusy(false);
    setOk(`File replaced (version ${d.versionNo}).${d.signatureRevoked ? " The previous signature was revoked — the document must be signed again." : ""}`);
    close(); setFile(null); router.refresh();
  };

  const s = doc.status;
  const btn = (m: Modal, label: string, cls = "secondary") => <button className={`btn ${cls}`} onClick={() => { setModal(m); setOk(null); }}>{label}</button>;

  const CONFIRM: Record<string, { title: string; action: string; needRemarks: boolean; cls: string; text: string; success: string }> = {
    UNDER_REVIEW: { title: "Mark as Under Review", action: "UNDER_REVIEW", needRemarks: false, cls: "", text: "Record that you are reviewing this document.", success: "Marked as under review." },
    APPROVE: { title: "Approve Document", action: "APPROVE", needRemarks: false, cls: "", text: "Approve this document. It will NOT be visible to Directors until you mark it as signed.", success: "Document approved." },
    REJECT: { title: "Reject Document", action: "REJECT", needRemarks: true, cls: "danger", text: "The uploader will see the rejection status and your remarks.", success: "Document rejected." },
    REVOKE_SIGNATURE: { title: "Revoke Signature", action: "REVOKE_SIGNATURE", needRemarks: true, cls: "danger", text: "The document returns to Approved and is immediately hidden from Directors.", success: "Signature revoked." },
    ARCHIVE: { title: "Archive Document", action: "ARCHIVE", needRemarks: false, cls: "", text: "Archived documents are hidden from Directors and can be un-archived later.", success: "Document archived." },
    DELETE: { title: "Delete Document (soft delete)", action: "DELETE", needRemarks: true, cls: "danger", text: "The document is removed from all lists but its files, versions and full audit history are retained and it can be restored by the Zonal Administrator. Permanent deletion is not available in the application.", success: "Document deleted (recoverable)." },
    RESTORE: { title: "Restore Document", action: "RESTORE", needRemarks: false, cls: "", text: "Restore this deleted document to its previous status.", success: "Document restored." },
  };

  return (
    <div className="card no-print">
      <h2>Administrator Actions</h2>
      {ok ? <div className="alert success">{ok}</div> : null}
      <div className="actions">
        {doc.deleted ? btn("RESTORE", "↺ Restore", "") : (<>
          {s === "PENDING_REVIEW" ? btn("UNDER_REVIEW", "Mark Under Review") : null}
          {["PENDING_REVIEW", "UNDER_REVIEW", "REJECTED"].includes(s) ? btn("APPROVE", "✓ Approve", "") : null}
          {["PENDING_REVIEW", "UNDER_REVIEW", "APPROVED"].includes(s) ? btn("REJECT", "✕ Reject", "danger") : null}
          {s === "APPROVED" ? btn("SIGN", "✍ Mark as Signed by Zonal Administrator", "gold") : null}
          {s === "SIGNED" ? btn("REVOKE_SIGNATURE", "Revoke Signature") : null}
          {s === "SIGNED" ? <button className="btn secondary" disabled={busy} onClick={() => run({ action: "SET_VISIBILITY", visible: !doc.directorVisible }, doc.directorVisible ? "Hidden from Directors." : "Visible to Directors.")}>{doc.directorVisible ? "Hide from Directors" : "Make visible to Directors"}</button> : null}
          {s !== "ARCHIVED" ? btn("EDIT", "Edit Metadata") : null}
          {s !== "ARCHIVED" ? btn("REPLACE", "Replace File") : null}
          {s !== "ARCHIVED" ? btn("ARCHIVE", "Archive") : <button className="btn secondary" disabled={busy} onClick={() => run({ action: "UNARCHIVE" }, "Document un-archived.")}>Un-archive</button>}
          {btn("DELETE", "Delete", "danger")}
        </>)}
      </div>
      {err && !modal ? <div className="alert error" style={{ marginTop: 10 }}>{err}</div> : null}

      {modal && CONFIRM[modal] ? (
        <div className="modal-back" onClick={close}><div className="modal" onClick={(e) => e.stopPropagation()}>
          <h2>{CONFIRM[modal].title}</h2><p className="muted">{CONFIRM[modal].text}</p>
          {err ? <div className="alert error">{err}</div> : null}
          <label className={CONFIRM[modal].needRemarks ? "req" : ""}>{modal === "DELETE" ? "Reason for deletion" : "Remarks"}</label>
          <textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} maxLength={2000} />
          <div className="actions" style={{ marginTop: 14, justifyContent: "flex-end" }}>
            <button className="btn secondary" onClick={close}>Cancel</button>
            <button className={`btn ${CONFIRM[modal].cls}`} disabled={busy || (CONFIRM[modal].needRemarks && remarks.trim().length < 3)} onClick={() => run({ action: CONFIRM[modal].action, remarks }, CONFIRM[modal].success)}>{busy ? "Saving…" : "Confirm"}</button>
          </div>
        </div></div>
      ) : null}

      {modal === "SIGN" ? (
        <div className="modal-back" onClick={close}><div className="modal" onClick={(e) => e.stopPropagation()}>
          <h2>Mark as Signed by Zonal Administrator</h2>
          <p className="muted small">This records an authenticated approval event against the current file version. It is not a cryptographic digital signature. Once signed, the document becomes visible to the Secretary and Directors.</p>
          {err ? <div className="alert error">{err}</div> : null}
          <div className="form-grid">
            <div><label>Signing official</label><input type="text" value={adminName} readOnly /></div>
            <div><label>Official designation</label><input type="text" value={designation} onChange={(e) => setDesignation(e.target.value)} maxLength={120} /></div>
            <div className="full"><label>Approval remarks</label><textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} maxLength={2000} /></div>
          </div>
          <p className="hint">Signing date, time (PKT), document version and approval event ID are recorded automatically.</p>
          <div className="actions" style={{ marginTop: 14, justifyContent: "flex-end" }}>
            <button className="btn secondary" onClick={close}>Cancel</button>
            <button className="btn gold" disabled={busy} onClick={() => run({ action: "SIGN", remarks, designation }, "Document marked as signed and released to Directors.")}>{busy ? "Signing…" : "Confirm & Sign"}</button>
          </div>
        </div></div>
      ) : null}

      {modal === "EDIT" ? (
        <div className="modal-back" onClick={close}><div className="modal" onClick={(e) => e.stopPropagation()}>
          <h2>Edit Metadata</h2>
          {err ? <div className="alert error">{err}</div> : null}
          <div className="form-grid">
            <div className="full"><label className="req">Title</label><input type="text" value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></div>
            <div className="full"><label className="req">Description</label><textarea value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></div>
            <div><label>Category</label><select value={edit.categoryId ?? ""} onChange={(e) => setEdit({ ...edit, categoryId: e.target.value || null })}><option value="">—</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
            <div><label>Reference / Diary No</label><input type="text" value={edit.referenceNo ?? ""} onChange={(e) => setEdit({ ...edit, referenceNo: e.target.value })} /></div>
            <div><label>Document Date</label><input type="date" value={edit.documentDate ?? ""} onChange={(e) => setEdit({ ...edit, documentDate: e.target.value })} /></div>
            <div><label>Department / Section</label><input type="text" value={edit.department ?? ""} onChange={(e) => setEdit({ ...edit, department: e.target.value })} /></div>
            <div><label>Office / Location</label><input type="text" value={edit.officeLocation ?? ""} onChange={(e) => setEdit({ ...edit, officeLocation: e.target.value })} /></div>
            <div className="full"><label>Remarks</label><textarea value={edit.remarks ?? ""} onChange={(e) => setEdit({ ...edit, remarks: e.target.value })} /></div>
          </div>
          <p className="hint">Document ID, uploader and upload timestamp cannot be changed.</p>
          <div className="actions" style={{ marginTop: 14, justifyContent: "flex-end" }}>
            <button className="btn secondary" onClick={close}>Cancel</button><button className="btn" disabled={busy} onClick={saveEdit}>{busy ? "Saving…" : "Save"}</button>
          </div>
        </div></div>
      ) : null}

      {modal === "REPLACE" ? (
        <div className="modal-back" onClick={close}><div className="modal" onClick={(e) => e.stopPropagation()}>
          <h2>Replace File</h2>
          <p className="muted small">The current file is preserved as an earlier version. {s === "SIGNED" ? <strong>This document is signed: replacing the file revokes the signature and hides it from Directors until it is signed again.</strong> : null}</p>
          {err ? <div className="alert error">{err}</div> : null}
          <label className="req">New file</label><input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <label className="req" style={{ marginTop: 12 }}>Reason</label><textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} />
          <div className="actions" style={{ marginTop: 14, justifyContent: "flex-end" }}>
            <button className="btn secondary" onClick={close}>Cancel</button><button className="btn" disabled={busy || !file || remarks.trim().length < 3} onClick={replace}>{busy ? "Uploading…" : "Replace"}</button>
          </div>
        </div></div>
      ) : null}
    </div>
  );
}
