"use client";
import { useEffect, useRef, useState } from "react";
import { apiFetch, uploadInChunks } from "./client-api";

type Cat = { id: string; name: string };
type Result = { submissionRef: string; documents: { documentNo: string; title: string; filename: string }[] };

const fmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Karachi", day: "2-digit", month: "short", year: "numeric" });
const fmtT = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Karachi", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true });

export function UploadForm({ t, categories, uploaderName, allowed, maxMb, maxFiles }: { t: Record<string, string>; categories: Cat[]; uploaderName: string; allowed: string[]; maxMb: number; maxFiles: number }) {
  const [files, setFiles] = useState<File[]>([]);
  const [over, setOver] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [now, setNow] = useState(new Date());
  const formRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    setErr(null);
    const next = [...files];
    for (const f of Array.from(list)) {
      const ext = f.name.split(".").pop()?.toLowerCase() ?? "";
      if (!allowed.includes(ext)) { setErr(`"${f.name}": .${ext} files are not permitted.`); continue; }
      if (f.size > maxMb * 1048576) { setErr(`"${f.name}" exceeds ${maxMb} MB.`); continue; }
      if (!next.some((x) => x.name === f.name && x.size === f.size)) next.push(f);
    }
    if (next.length > maxFiles) { setErr(`At most ${maxFiles} files per submission.`); next.length = maxFiles; }
    setFiles(next);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!files.length) return setErr("Please attach at least one file.");
    const fd = new FormData(formRef.current!);
    setErr(null);
    setProgress(0);
    try {
      const total = files.reduce((a, f) => a + f.size, 0);
      let done = 0;
      const stageIds: string[] = [];
      for (const f of files) {
        const base = done;
        stageIds.push(await uploadInChunks(f, (sent) => setProgress(Math.min(99, Math.round(((base + sent) / total) * 100)))));
        done += f.size;
      }
      setProgress(100);
      const body: Record<string, unknown> = { stageIds };
      for (const k of ["title", "description", "categoryId", "referenceNo", "documentDate", "department", "officeLocation", "remarks"]) body[k] = String(fd.get(k) ?? "");
      const d = await apiFetch<Result>("/api/documents", { body });
      setResult(d);
      setFiles([]);
      formRef.current?.reset();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setProgress(null);
    }
  };

  return (
    <>
      {result ? (
        <div className="alert success">
          <strong>{t["upload.success"]}</strong> {t["upload.ref2"]}: <span className="mono">{result.submissionRef}</span> — {t["upload.status"]}
          <ul style={{ margin: "6px 0 0" }}>{result.documents.map((d) => <li key={d.documentNo}><span className="mono">{d.documentNo}</span> — {d.title}</li>)}</ul>
        </div>
      ) : null}
      {err ? <div className="alert error" role="alert">{err}</div> : null}
      <form ref={formRef} onSubmit={submit} className="card">
        <h2>{t["upload.details"]}</h2>
        <div className="form-grid">
          <div className="full"><label className="req">{t["upload.docTitle"]}</label><input type="text" name="title" required minLength={3} maxLength={250} /></div>
          <div><label>{t["upload.by"]}</label><input type="text" value={uploaderName} readOnly tabIndex={-1} /><div className="hint">{t["upload.byHint"]}</div></div>
          <div><label>{t["upload.date"]}</label><input type="text" value={fmt.format(now)} readOnly tabIndex={-1} /><div className="hint">{t["upload.dateHint"]}</div></div>
          <div><label>{t["upload.time"]}</label><input type="text" value={fmtT.format(now)} readOnly tabIndex={-1} /></div>
          <div><label>{t["upload.docId"]}</label><input type="text" value={t["upload.docIdValue"]} readOnly tabIndex={-1} /></div>
          <div className="full"><label className="req">{t["upload.description"]}</label><textarea name="description" required minLength={3} maxLength={4000} /></div>
          <div><label>{t["upload.category"]}</label><select name="categoryId" defaultValue=""><option value="">{t["upload.select"]}</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
          <div><label>{t["upload.ref"]}</label><input type="text" name="referenceNo" maxLength={100} /></div>
          <div><label>{t["upload.docDate"]}</label><input type="date" name="documentDate" /></div>
          <div><label>{t["upload.dept"]}</label><input type="text" name="department" maxLength={150} /></div>
          <div><label>{t["upload.office"]}</label><input type="text" name="officeLocation" maxLength={150} /></div>
          <div className="full"><label>{t["upload.remarks"]}</label><textarea name="remarks" maxLength={2000} style={{ minHeight: 60 }} /></div>
        </div>

        <h2 style={{ marginTop: 22 }}>{t["upload.files"]}</h2>
        <div className={`dropzone ${over ? "over" : ""}`} onClick={() => inputRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); addFiles(e.dataTransfer.files); }}>
          <div style={{ fontSize: "1.6rem" }}>⇪</div>
          <strong>{t["upload.drop"]}</strong>
          <div className="hint">{t["upload.allowed"]}: {allowed.map((a) => "." + a).join(", ")} · {t["upload.max"]} {maxMb} MB {t["upload.each"]} · {t["upload.upTo"]} {maxFiles} {t["upload.filesMixed"]}</div>
          <input ref={inputRef} type="file" name="files" multiple hidden accept={allowed.map((a) => "." + a).join(",")} onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
        </div>
        {files.length ? (
          <ul className="file-list">{files.map((f, i) => (
            <li key={f.name + i}><span>{f.name} <span className="muted">({(f.size / 1048576).toFixed(2)} MB)</span></span>
              <button type="button" className="btn secondary sm" onClick={() => setFiles(files.filter((_, j) => j !== i))} disabled={progress !== null}>{t["upload.remove"]}</button></li>))}</ul>
        ) : null}
        {files.length > 1 ? <div className="hint">{t["upload.multiHint"]}</div> : null}
        {progress !== null ? (<><div className="progress"><div style={{ width: `${progress}%` }} /></div><div className="hint">{progress < 100 ? `${t["upload.uploading"]} ${progress}%` : t["upload.securing"]}</div></>) : null}
        <div className="actions" style={{ marginTop: 18 }}>
          <button className="btn" disabled={progress !== null}>{t["upload.submit"]}</button>
        </div>
        <p className="hint">{t["upload.note"]}</p>
      </form>
    </>
  );
}
