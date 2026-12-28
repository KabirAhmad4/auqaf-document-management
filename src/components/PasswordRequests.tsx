"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { apiFetch } from "./client-api";

/** Dashboard notification: users who asked for a new password. */
export function PasswordRequests({ items }: { items: { userId: string; fullName: string; username: string; designation: string; when: string }[] }) {
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  if (!items.length) return null;
  const dismiss = async (userId: string) => {
    try { await apiFetch("/api/password-requests", { body: { userId } }); router.refresh(); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <div className="card" style={{ marginBottom: 16, borderColor: "var(--gold)", borderWidth: 2 }}>
      <h2>🔔 Password requests ({items.length})</h2>
      <p className="muted small">Check with the person first (for example by phone), because anyone who knows a username can send a request.</p>
      {err ? <div className="alert error">{err}</div> : null}
      {items.map((r) => (
        <div key={r.userId} style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", justifyContent: "space-between", padding: "10px 0", borderTop: "1px solid var(--line)" }}>
          <div><strong>{r.fullName}</strong> <span className="mono muted">({r.username})</span><div className="muted small">{r.designation} · {r.when}</div></div>
          <div className="actions"><Link className="btn gold sm" href={`/users?password=${r.userId}`}>Give new password</Link><button className="btn secondary sm" onClick={() => dismiss(r.userId)}>Ignore</button></div>
        </div>))}
    </div>
  );
}
