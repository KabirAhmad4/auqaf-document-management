"use client";
import { useEffect, useState } from "react";

export function LoginForm({ notice, t }: { notice?: string; t: Record<string, string> }) {
  const [username, setU] = useState("");
  const [password, setP] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [remember, setRemember] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [sent, setSent] = useState(false);
  useEffect(() => {
    // Phones are personal, so default to staying signed in; office PCs may be shared.
    setRemember(window.matchMedia("(pointer: coarse)").matches);
    // Already signed in, but opened from a link in another app (cookie withheld on that first visit).
    fetch("/api/auth/me", { credentials: "same-origin" }).then((r) => { if (r.ok) window.location.replace("/dashboard"); }).catch(() => {});
  }, []);
  const askAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const res = await fetch("/api/auth/forgot-password", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username }) });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Request failed");
      setSent(true); setForgot(false);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username, password, remember }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error ?? "Login failed");
      window.location.href = d.mustChangePassword ? "/change-password" : "/dashboard";
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };
  if (forgot) return (
    <form onSubmit={askAdmin} className="stack">
      {err ? <div className="alert error" role="alert">{err}</div> : null}
      <p>{t["login.askHelp"]}</p>
      <div>
        <label htmlFor="fu">{t["login.username"]}</label>
        <input id="fu" type="text" autoComplete="username" value={username} onChange={(e) => setU(e.target.value)} required maxLength={60} autoFocus />
      </div>
      <button className="btn" style={{ width: "100%", justifyContent: "center", padding: 11 }} disabled={busy}>{t["login.askSend"]}</button>
      <button type="button" className="btn secondary" style={{ width: "100%", justifyContent: "center" }} onClick={() => { setErr(null); setForgot(false); }}>{t["login.back"]}</button>
    </form>
  );
  return (
    <form onSubmit={submit} className="stack" autoComplete="on">
      {notice ? <div className="alert info">{notice}</div> : null}
      {sent ? <div className="alert success">{t["login.askSent"]}</div> : null}
      {err ? <div className="alert error" role="alert">{err}</div> : null}
      <div>
        <label htmlFor="u">{t["login.username"]}</label>
        <input id="u" type="text" autoComplete="username" value={username} onChange={(e) => setU(e.target.value)} required maxLength={60} autoFocus />
      </div>
      <div>
        <label htmlFor="p">{t["login.password"]}</label>
        <input id="p" type="password" autoComplete="current-password" value={password} onChange={(e) => setP(e.target.value)} required maxLength={200} />
      </div>
      <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} style={{ width: "auto" }} />{t["login.remember"]}</label>
      <button className="btn" style={{ width: "100%", justifyContent: "center", padding: 11 }} disabled={busy}>{busy ? t["login.busy"] : t["login.submit"]}</button>
      <button type="button" className="btn secondary" style={{ width: "100%", justifyContent: "center" }} onClick={() => { setErr(null); setSent(false); setForgot(true); }}>{t["login.forgot"]}</button>
    </form>
  );
}
