"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "./client-api";

type Props = {
  active: boolean;
  configured: boolean;
  redirectUri: string;
  connection: { email: string; connectedAt: string; connectedBy: string } | null;
  loadError: string | null;
  notice: { type: "success" | "error"; text: string } | null;
};

export function DriveCard({ active, configured, redirectUri, connection, loadError, notice }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const disconnect = async () => {
    if (!confirm("Disconnect Google Drive?\n\nUploads will stop and stored files cannot be opened until the SAME Google account is connected again. No files are deleted.")) return;
    setBusy(true); setErr(null);
    try { await apiFetch("/api/google/disconnect", { method: "POST" }); router.replace("/settings"); router.refresh(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <h2>Google Drive {connection ? <span className="badge" style={{ background: "var(--green-100)", color: "var(--green-900)" }}>Connected</span> : <span className="badge" style={{ background: "var(--amber-bg)", color: "var(--amber)" }}>Not connected</span>}</h2>
      {notice && (notice.type === "error" || connection) ? <div className={`alert ${notice.type}`}>{notice.text}</div> : null}
      {err || loadError ? <div className="alert error">{err ?? loadError}</div> : null}
      {!active ? <div className="alert info small">This server is not set to store files in Google Drive (STORAGE_DRIVER).</div> : null}
      {connection ? (
        <p>Files are stored in <strong>{connection.email || "the connected Google account"}</strong>.<br />
          <span className="muted small">Connected by {connection.connectedBy} on {connection.connectedAt}</span></p>
      ) : (
        <p className="muted">Sign in with the department&apos;s Google account on Google&apos;s own page. This system never sees the password and can only reach files it created itself.</p>
      )}
      {!configured ? (
        <div className="alert warn small">Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the server first. Authorised redirect URI for Google Cloud:<br /><code style={{ wordBreak: "break-all" }}>{redirectUri}</code></div>
      ) : null}
      <div className="actions">
        {/* Plain link: this leaves the site for Google's sign-in page. */}
        {configured ? <a className={`btn${connection ? " secondary" : ""}`} href="/api/google/connect">{connection ? "Reconnect" : "Connect Google Drive"}</a> : null}
        {connection || loadError ? <button className="btn danger" onClick={disconnect} disabled={busy}>Disconnect</button> : null}
      </div>
    </div>
  );
}
