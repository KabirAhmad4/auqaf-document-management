"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "./client-api";

export function CategoriesClient({ categories }: { categories: { id: string; name: string; code: string; isActive: boolean; count: number }[] }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const add = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    try { await apiFetch("/api/categories", { body: { name, code } }); setName(""); setCode(""); router.refresh(); } catch (e) { setErr((e as Error).message); }
  };
  const toggle = async (id: string, isActive: boolean) => {
    try { await apiFetch(`/api/categories/${id}`, { method: "PATCH", body: { isActive } }); router.refresh(); } catch (e) { setErr((e as Error).message); }
  };
  const rename = async (id: string, current: string) => {
    const n = prompt("New category name", current);
    if (!n || n === current) return;
    try { await apiFetch(`/api/categories/${id}`, { method: "PATCH", body: { name: n } }); router.refresh(); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <>
      {err ? <div className="alert error">{err}</div> : null}
      <form className="card filters" onSubmit={add} style={{ marginBottom: 14 }}>
        <div style={{ gridColumn: "span 2" }}><label className="req">Category name</label><input type="text" value={name} onChange={(e) => setName(e.target.value)} required /></div>
        <div><label className="req">Code</label><input type="text" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} required placeholder="e.g. ORDER" /></div>
        <div><button className="btn">+ Add Category</button></div>
      </form>
      <div className="card"><div className="table-wrap"><table><thead><tr><th>Name</th><th>Code</th><th>Documents</th><th>Status</th><th></th></tr></thead><tbody>
        {categories.map((c) => <tr key={c.id}><td>{c.name}</td><td className="mono">{c.code}</td><td>{c.count}</td><td><span className={`badge ${c.isActive ? "b-active" : "b-inactive"}`}>{c.isActive ? "Active" : "Inactive"}</span></td>
          <td><div className="actions"><button className="btn secondary sm" onClick={() => rename(c.id, c.name)}>Rename</button><button className="btn secondary sm" onClick={() => toggle(c.id, !c.isActive)}>{c.isActive ? "Deactivate" : "Activate"}</button></div></td></tr>)}
      </tbody></table></div><p className="hint">Categories are never deleted because documents reference them; deactivate a category to hide it from the upload form.</p></div>
    </>
  );
}

type Settings = { allowedExtensions: string[]; maxFileSizeMb: number; maxFilesPerSubmission: number; zipEnabled: boolean; sessionIdleMinutes: number; departmentName: string };

export function SettingsClient({ settings, fileTypes }: { settings: Settings; fileTypes: { ext: string; label: string }[] }) {
  const router = useRouter();
  const [s, setS] = useState(settings);
  const [msg, setMsg] = useState<{ t: "success" | "error"; m: string } | null>(null);
  const toggleExt = (ext: string) => setS({ ...s, allowedExtensions: s.allowedExtensions.includes(ext) ? s.allowedExtensions.filter((e) => e !== ext) : [...s.allowedExtensions, ext] });
  const save = async () => {
    try { await apiFetch("/api/settings", { method: "PUT", body: s }); setMsg({ t: "success", m: "Settings saved." }); router.refresh(); } catch (e) { setMsg({ t: "error", m: (e as Error).message }); }
  };
  return (
    <div className="card">
      {msg ? <div className={`alert ${msg.t}`}>{msg.m}</div> : null}
      <h2>File Upload Policy</h2>
      <label>Permitted file formats</label>
      <div className="actions" style={{ marginBottom: 14 }}>
        {fileTypes.filter((f) => f.ext !== "zip").map((f) => (
          <label key={f.ext} style={{ fontWeight: 400, display: "flex", gap: 6, alignItems: "center", border: "1px solid var(--line)", padding: "5px 10px", borderRadius: 6 }}>
            <input type="checkbox" checked={s.allowedExtensions.includes(f.ext)} onChange={() => toggleExt(f.ext)} />.{f.ext} <span className="muted small">{f.label}</span></label>))}
      </div>
      <label style={{ fontWeight: 400, display: "flex", gap: 8, alignItems: "center", marginBottom: 14 }}>
        <input type="checkbox" checked={s.zipEnabled} onChange={(e) => setS({ ...s, zipEnabled: e.target.checked })} />
        <span><strong>Allow ZIP archives (.zip)</strong> — archives are malware-scanned and stored as-is; they are never extracted on the server.</span></label>
      <div className="form-grid">
        <div><label>Maximum file size (MB)</label><input type="number" min={1} max={1024} value={s.maxFileSizeMb} onChange={(e) => setS({ ...s, maxFileSizeMb: Number(e.target.value) })} /></div>
        <div><label>Maximum files per submission</label><input type="number" min={1} max={50} value={s.maxFilesPerSubmission} onChange={(e) => setS({ ...s, maxFilesPerSubmission: Number(e.target.value) })} /></div>
      </div>
      <h2 style={{ marginTop: 22 }}>Security &amp; General</h2>
      <div className="form-grid">
        <div><label>Automatic logout after inactivity (minutes)</label><input type="number" min={5} max={240} value={s.sessionIdleMinutes} onChange={(e) => setS({ ...s, sessionIdleMinutes: Number(e.target.value) })} /></div>
        <div><label>Department name (header)</label><input type="text" value={s.departmentName} onChange={(e) => setS({ ...s, departmentName: e.target.value })} /></div>
      </div>
      <div className="actions" style={{ marginTop: 18 }}><button className="btn" onClick={save}>Save Settings</button></div>
    </div>
  );
}
