"use client";
import { useState } from "react";

export function PasswordForm({ forced, strict }: { forced?: boolean; strict: boolean }) {
  const [current, setCurrent] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [msg, setMsg] = useState<{ type: "error" | "success"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pw !== pw2) return setMsg({ type: "error", text: "The new passwords do not match" });
    setBusy(true);
    setMsg(null);
    const res = await fetch("/api/auth/change-password", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ currentPassword: current, newPassword: pw }) });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setMsg({ type: "error", text: d.error ?? "Failed" });
    if (forced) window.location.href = "/dashboard";
    else { setMsg({ type: "success", text: "Password changed. Other sessions have been signed out." }); setCurrent(""); setPw(""); setPw2(""); }
  };
  return (
    <form onSubmit={submit} style={{ display: "grid", gap: 14, maxWidth: 420 }}>
      {msg ? <div className={`alert ${msg.type}`}>{msg.text}</div> : null}
      <div><label className="req">Current password</label><input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required /></div>
      <div><label className="req">New password</label><input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} required />
        {strict ? <div className="hint">Administrator account: at least 10 characters with upper-case, lower-case, a digit and a symbol.</div> : null}</div>
      <div><label className="req">Confirm new password</label><input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} required /></div>
      <button className="btn" disabled={busy}>{busy ? "Saving…" : "Save Password"}</button>
    </form>
  );
}
