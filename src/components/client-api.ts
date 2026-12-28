"use client";

export async function apiFetch<T = unknown>(url: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(url, {
    method: opts.method ?? (opts.body ? "POST" : "GET"),
    headers: opts.body ? { "content-type": "application/json" } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    credentials: "same-origin",
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    window.location.href = "/login?expired=1";
    throw new Error("Session expired");
  }
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
  return data as T;
}

/** Uploads one file in chunks (each under Vercel's request limit). Returns the staging id. */
export async function uploadInChunks(file: File, onBytes: (sent: number) => void): Promise<string> {
  const init = await apiFetch<{ stageId: string; chunkBytes: number; totalChunks: number }>("/api/uploads", { body: { filename: file.name, size: file.size } });
  let sent = 0;
  for (let i = 0; i < init.totalChunks; i++) {
    const blob = file.slice(i * init.chunkBytes, (i + 1) * init.chunkBytes);
    let attempt = 0;
    for (;;) {
      const res = await fetch(`/api/uploads/${init.stageId}?index=${i}`, { method: "PUT", body: blob, credentials: "same-origin", headers: { "content-type": "application/octet-stream" } });
      if (res.ok) break;
      if (res.status === 401) { window.location.href = "/login?expired=1"; throw new Error("Session expired"); }
      if (++attempt >= 3 || res.status < 500) throw new Error((await res.json().catch(() => ({}))).error ?? `Upload failed (${res.status})`);
    }
    sent += blob.size;
    onBytes(sent);
  }
  return init.stageId;
}
