import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { withSystem } from "./prisma";
import { appUrl } from "./app-url";

/**
 * Google Drive storage via OAuth (scope drive.file: the app can only see files it created).
 * The Zonal Administrator connects the Google account once from Settings; only an
 * encrypted refresh token is stored (never the Google password).
 */
const SECRET_KEY = "google_drive";
const ROOT_FOLDER = "Auqaf DMS – Documents";
export const DRIVE_SCOPES = "https://www.googleapis.com/auth/drive.file openid email";

function key() {
  const s = process.env.APP_SECRET;
  if (!s || s.length < 16) throw new Error("APP_SECRET (at least 16 characters) must be set");
  return createHash("sha256").update(s).digest();
}
export function encrypt(plain: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString("base64")).join(".");
}
export function decrypt(blob: string) {
  const [iv, tag, enc] = blob.split(".").map((p) => Buffer.from(p, "base64"));
  const d = createDecipheriv("aes-256-gcm", key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
}

export function googleConfigured() {
  return !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}
export const redirectUri = () => `${appUrl()}/api/google/callback`;

type Stored = { refreshToken: string; email: string; connectedAt: string; connectedBy: string };

export async function saveConnection(data: Stored) {
  await withSystem((tx) =>
    tx.integrationSecret.upsert({ where: { key: SECRET_KEY }, create: { key: SECRET_KEY, value: encrypt(JSON.stringify(data)) }, update: { value: encrypt(JSON.stringify(data)) } }),
  );
  cachedToken = null;
  folderCache.clear();
}
export async function getConnection(): Promise<Stored | null> {
  const row = await withSystem((tx) => tx.integrationSecret.findUnique({ where: { key: SECRET_KEY } }));
  return row ? (JSON.parse(decrypt(row.value)) as Stored) : null;
}
export async function disconnect() {
  await withSystem((tx) => tx.integrationSecret.deleteMany({ where: { key: SECRET_KEY } }));
  cachedToken = null;
}

let cachedToken: { token: string; exp: number } | null = null;
async function accessToken(): Promise<string> {
  if (cachedToken && cachedToken.exp > Date.now() + 60_000) return cachedToken.token;
  const conn = await getConnection();
  if (!conn) throw new Error("Google Drive is not connected. The Zonal Administrator must connect it in Settings.");
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, refresh_token: conn.refreshToken, grant_type: "refresh_token" }),
  });
  const d = await r.json();
  if (!r.ok) throw new Error(`Google token refresh failed: ${d.error ?? r.status}. Reconnect Google Drive in Settings.`);
  cachedToken = { token: d.access_token, exp: Date.now() + d.expires_in * 1000 };
  return cachedToken.token;
}

async function gfetch(url: string, init: RequestInit = {}) {
  const r = await fetch(url, { ...init, headers: { ...(init.headers ?? {}), authorization: `Bearer ${await accessToken()}` } });
  if (!r.ok) throw new Error(`Google Drive error ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r;
}

const folderCache = new Map<string, string>();
async function folder(name: string, parent?: string): Promise<string> {
  const ck = `${parent ?? "root"}/${name}`;
  const hit = folderCache.get(ck);
  if (hit) return hit;
  const q = [`name = '${name.replace(/'/g, "\\'")}'`, "mimeType = 'application/vnd.google-apps.folder'", "trashed = false", parent ? `'${parent}' in parents` : "'root' in parents"].join(" and ");
  const list = await (await gfetch(`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id)&spaces=drive`)).json();
  let id: string = list.files?.[0]?.id;
  if (!id) {
    const created = await (await gfetch("https://www.googleapis.com/drive/v3/files?fields=id", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ name, mimeType: "application/vnd.google-apps.folder", ...(parent ? { parents: [parent] } : {}) }),
    })).json();
    id = created.id;
  }
  folderCache.set(ck, id);
  return id;
}

/** Uploads bytes unmodified; returns the Drive file id. */
export async function driveUpload(path: string, body: Buffer, mime: string, sha256: string): Promise<string> {
  const parts = path.split("/");
  const name = parts.pop()!;
  let parent = await folder(ROOT_FOLDER);
  for (const p of parts) parent = await folder(p, parent);
  const init = await gfetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id", {
    method: "POST",
    headers: { "content-type": "application/json; charset=UTF-8", "x-upload-content-type": mime, "x-upload-content-length": String(body.length) },
    body: JSON.stringify({ name, parents: [parent], appProperties: { sha256, app: "auqaf-dms" } }),
  });
  const session = init.headers.get("location");
  if (!session) throw new Error("Google Drive did not return an upload session");
  const put = await fetch(session, { method: "PUT", headers: { "content-type": mime }, body: new Uint8Array(body) });
  if (!put.ok) throw new Error(`Google Drive upload failed (${put.status})`);
  return (await put.json()).id;
}

export async function driveDownload(id: string): Promise<Buffer> {
  if (!/^[A-Za-z0-9_-]{10,}$/.test(id)) throw new Error("Invalid Drive id");
  const r = await gfetch(`https://www.googleapis.com/drive/v3/files/${id}?alt=media`);
  return Buffer.from(await r.arrayBuffer());
}

export async function driveQuota(): Promise<{ limit: number | null; usage: number; usageInDrive: number; email: string } | null> {
  const conn = await getConnection();
  if (!conn) return null;
  const d = await (await gfetch("https://www.googleapis.com/drive/v3/about?fields=storageQuota,user(emailAddress)")).json();
  const q = d.storageQuota ?? {};
  return { limit: q.limit ? Number(q.limit) : null, usage: Number(q.usage ?? 0), usageInDrive: Number(q.usageInDrive ?? 0), email: d.user?.emailAddress ?? conn.email };
}
