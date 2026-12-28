"use client";
import { useState } from "react";
import { easyPassword } from "./easy-password";
import { useRouter } from "next/navigation";
import { apiFetch } from "./client-api";

type U = { id: string; fullName: string; employeeId: string; designation: string; designationType: string; department: string | null; mobile: string | null; email: string | null; username: string; roleCode: string; isActive: boolean; locked: boolean; lastLogin: string; docs: number };

const DESIG: Record<string, [string, string][]> = {
  SUPER_ADMIN: [["ZONAL_ADMINISTRATOR", "Zonal Administrator"]],
  DIRECTOR: [["SECRETARY", "Secretary"], ["DIRECTOR_ADMINISTRATION", "Director Administration"], ["DIRECTOR_STATE_AUQAF", "Director State Auqaf"]],
  UPLOADER: [["MANAGER", "Manager"], ["STAFF", "Staff"]],
};
const ROLE: Record<string, string> = { SUPER_ADMIN: "Zonal Administrator", DIRECTOR: "Directorial Viewer", UPLOADER: "Uploader" };
const empty = { fullName: "", employeeId: "", designation: "", designationType: "STAFF", department: "", mobile: "", email: "", username: "", roleCode: "UPLOADER", password: "" };

export function UsersClient({ users, selfId, passwordFor, siteUrl }: { users: U[]; selfId: string; passwordFor?: string; siteUrl: string }) {
  const router = useRouter();
  const [form, setForm] = useState<typeof empty | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  // Opened directly from a dashboard password request
  const [pwUser, setPwUser] = useState<U | null>(users.find((u) => u.id === passwordFor && u.id !== selfId) ?? null);
  const [newPw, setNewPw] = useState("");
  const [share, setShare] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const loginMessage = (username: string, password: string) =>
    `Auqaf Document System\nWebsite: ${siteUrl || window.location.origin}\nUsername: ${username}\nPassword: ${password}`;
  const showShare = (username: string, password: string) => { setCopied(false); setShare(loginMessage(username, password)); };
  const [busy, setBusy] = useState(false);

  const open = (u?: U) => {
    setErr(null);
    setEditId(u?.id ?? null);
    setForm(u ? { ...empty, ...u, department: u.department ?? "", mobile: u.mobile ?? "", email: u.email ?? "", password: "" } : { ...empty });
  };
  const save = async () => {
    if (!form) return;
    setBusy(true); setErr(null);
    try {
      if (editId) {
        const { password: _p, username: _u, ...rest } = form;
        await apiFetch(`/api/users/${editId}`, { method: "PATCH", body: rest });
        setMsg("User updated.");
      } else {
        const { employeeId: _e, ...body } = form;
        const created = await apiFetch<{ employeeId: string }>("/api/users", { body });
        setMsg(`Account "${form.username}" created. Employee ID: ${created.employeeId}`);
        showShare(form.username, form.password);
      }
      setForm(null); router.refresh();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const patch = async (id: string, body: Record<string, unknown>, ok: string) => {
    try { await apiFetch(`/api/users/${id}`, { method: "PATCH", body }); setMsg(ok); router.refresh(); } catch (e) { setMsg(null); setErr((e as Error).message); }
  };
  const reset = async (u: U) => {
    setBusy(true); setErr(null);
    try {
      await apiFetch(`/api/users/${u.id}/reset-password`, { body: { password: newPw } });
      setMsg(`New password saved for ${u.fullName}.`); showShare(u.username, newPw);
      setPwUser(null); setNewPw(""); router.refresh();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const set = (k: keyof typeof empty, v: string) => setForm((f) => (f ? { ...f, [k]: v } : f));

  return (
    <>
      <div className="actions" style={{ marginBottom: 12 }}><button className="btn gold" onClick={() => open()}>+ Create User</button></div>
      {msg ? <div className="alert success">{msg}</div> : null}
      {err && !form && !pwUser ? <div className="alert error">{err}</div> : null}
      {share ? (
        <div className="alert info"><strong>Send these login details to the user (shown once):</strong><pre className="mono" style={{ whiteSpace: "pre-wrap", wordBreak: "break-all", margin: "8px 0" }}>{share}</pre>
          <button className="btn sm" onClick={async () => { try { await navigator.clipboard.writeText(share); setCopied(true); } catch { setErr("Could not copy. Please select the text and copy it."); } }}>{copied ? "Copied ✓" : "Copy login details"}</button> <button className="btn sm secondary" onClick={() => setShare(null)}>Done</button></div>
      ) : null}
      {pwUser ? (
        <div className="modal-back" onClick={() => setPwUser(null)}><form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); reset(pwUser); }} style={{ maxWidth: 460 }}>
          <h2>New password for {pwUser.fullName}</h2>
          {err ? <div className="alert error">{err}</div> : null}
          <label className="req">Password</label>
          <div style={{ display: "flex", gap: 6 }}><input type="text" value={newPw} onChange={(e) => setNewPw(e.target.value)} autoComplete="off" autoFocus required maxLength={128} /><button type="button" className="btn secondary sm" onClick={() => setNewPw(easyPassword(pwUser.roleCode))}>Generate</button></div>
          <div className="hint">{pwUser.roleCode === "SUPER_ADMIN" ? "Administrator accounts need 10+ characters with upper, lower, digit and symbol." : "Any password you like. The user can keep it."} The old password stops working and the user is signed out everywhere.</div>
          <div className="actions" style={{ marginTop: 16, justifyContent: "flex-end" }}><button type="button" className="btn secondary" onClick={() => setPwUser(null)}>Cancel</button><button className="btn" disabled={busy}>{busy ? "Saving…" : "Save"}</button></div>
        </form></div>
      ) : null}
      <div className="card"><div className="table-wrap"><table>
        <thead><tr><th>Name</th><th>Employee ID</th><th>Username</th><th>Role / Designation</th><th>Contact</th><th>Uploads</th><th>Last login (PKT)</th><th>Status</th><th></th></tr></thead>
        <tbody>{users.map((u) => (
          <tr key={u.id}><td><strong>{u.fullName}</strong><div className="muted small">{u.department ?? ""}</div></td><td className="mono">{u.employeeId}</td><td className="mono">{u.username}</td>
            <td>{ROLE[u.roleCode]}<div className="muted small">{u.designation}</div></td><td className="small">{u.mobile ?? ""}<div>{u.email ?? ""}</div></td><td>{u.docs}</td><td className="small">{u.lastLogin}</td>
            <td><span className={`badge ${u.isActive ? "b-active" : "b-inactive"}`}>{u.isActive ? "Active" : "Inactive"}</span>{u.locked ? <div><span className="badge b-REJECTED">Locked</span></div> : null}</td>
            <td><div className="actions">
              <button className="btn secondary sm" onClick={() => open(u)}>Edit</button>
              <button className="btn secondary sm" onClick={() => { setErr(null); setNewPw(""); setPwUser(u); }} hidden={u.id === selfId}>Set password</button>
              {u.locked ? <button className="btn secondary sm" onClick={() => patch(u.id, { unlock: true }, "Account unlocked.")}>Unlock</button> : null}
              {u.id !== selfId ? (u.isActive
                ? <button className="btn danger sm" onClick={() => confirm(`Deactivate ${u.fullName}? All their sessions end immediately.`) && patch(u.id, { isActive: false }, "Account deactivated.")}>Deactivate</button>
                : <button className="btn sm" onClick={() => patch(u.id, { isActive: true }, "Account reactivated.")}>Reactivate</button>) : null}
            </div></td></tr>))}</tbody>
      </table></div></div>

      {form ? (
        <div className="modal-back" onClick={() => setForm(null)}><div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 720 }}>
          <h2>{editId ? "Edit User" : "Create User Account"}</h2>
          {err ? <div className="alert error">{err}</div> : null}
          <div className="form-grid">
            <div><label className="req">Full Name</label><input type="text" value={form.fullName} onChange={(e) => set("fullName", e.target.value)} /></div>
            <div><label>Employee ID</label><input type="text" value={editId ? form.employeeId : "Added automatically"} disabled readOnly /></div>
            <div><label className="req">Assigned Role</label><select value={form.roleCode} disabled={editId === selfId} onChange={(e) => { const r = e.target.value; setForm({ ...form, roleCode: r, designationType: DESIG[r][0][0] }); }}>
              {Object.entries(ROLE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>{editId === selfId ? <div className="hint">You cannot change your own role.</div> : null}</div>
            <div><label className="req">Designation Type</label><select value={form.designationType} onChange={(e) => set("designationType", e.target.value)}>{DESIG[form.roleCode].map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
            <div><label className="req">Designation (title)</label><input type="text" value={form.designation} onChange={(e) => set("designation", e.target.value)} placeholder="e.g. Assistant Manager (Estates)" /></div>
            <div><label>Department / Office</label><input type="text" value={form.department} onChange={(e) => set("department", e.target.value)} /></div>
            <div><label>Mobile Number</label><input type="text" value={form.mobile} onChange={(e) => set("mobile", e.target.value)} /></div>
            <div><label>Email Address</label><input type="email" value={form.email} onChange={(e) => set("email", e.target.value)} /></div>
            {!editId ? (<>
              <div><label className="req">Username</label><input type="text" value={form.username} onChange={(e) => set("username", e.target.value.toLowerCase())} autoComplete="off" /></div>
              <div><label className="req">Password</label><div style={{ display: "flex", gap: 6 }}><input type="text" value={form.password} onChange={(e) => set("password", e.target.value)} autoComplete="off" /><button type="button" className="btn secondary sm" onClick={() => set("password", easyPassword(form.roleCode))}>Generate</button></div><div className="hint">{form.roleCode === "SUPER_ADMIN" ? "Administrator accounts need 10+ characters with upper, lower, digit and symbol." : "Any password you like. The user can keep it."}</div></div>
            </>) : null}
          </div>
          <div className="actions" style={{ marginTop: 16, justifyContent: "flex-end" }}>
            <button className="btn secondary" onClick={() => setForm(null)}>Cancel</button><button className="btn" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
          </div>
        </div></div>
      ) : null}
    </>
  );
}
