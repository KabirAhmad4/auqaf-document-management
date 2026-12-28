/**
 * End-to-end authorization test suite — acceptance Test Cases 1–10 and more.
 *
 * Runs against a RUNNING server (BASE_URL) and the database (DATABASE_URL, app role).
 * Requires a freshly seeded first administrator:
 *   ROLE_TEST_ADMIN_USERNAME / ROLE_TEST_ADMIN_PASSWORD  (the seed credentials)
 * Creates its own test accounts and documents (prefixed "rt-"), so run it
 * against a test/staging database, never production.
 *
 *   npm run test:roles
 */
import { randomBytes } from "node:crypto";
import { Client } from "pg";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const ADMIN_USER = process.env.ROLE_TEST_ADMIN_USERNAME ?? process.env.SEED_ADMIN_USERNAME ?? "";
let ADMIN_PW = process.env.ROLE_TEST_ADMIN_PASSWORD ?? process.env.SEED_ADMIN_PASSWORD ?? "";
const RUN = randomBytes(3).toString("hex");

let passed = 0;
let failed = 0;
const failures: string[] = [];
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) { passed++; console.log(`  ✔ ${name}`); }
  else { failed++; failures.push(name); console.log(`  ✘ ${name}`, extra ?? ""); }
}
const section = (s: string) => console.log(`\n▶ ${s}`);
const strongPw = () => "Rt!" + randomBytes(9).toString("base64url") + "9a";

class Session {
  cookie = "";
  constructor(public label: string) {}
  async req(path: string, init: { method?: string; json?: unknown; raw?: Blob; origin?: string | null } = {}) {
    const headers: Record<string, string> = {};
    if (this.cookie) headers.cookie = this.cookie;
    if (init.origin !== null) headers.origin = init.origin ?? BASE;
    let body: BodyInit | undefined;
    if (init.json !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(init.json); }
    if (init.raw) { headers["content-type"] = "application/octet-stream"; body = init.raw; }
    const res = await fetch(BASE + path, { method: init.method ?? (body ? "POST" : "GET"), headers, body, redirect: "manual" });
    const set = res.headers.get("set-cookie");
    if (set) {
      const m = /(?:__Host-)?aqr_session=([^;]*)/.exec(set);
      if (m) this.cookie = m[1] ? `${set.startsWith("__Host-") ? "__Host-" : ""}aqr_session=${m[1]}` : "";
    }
    return res;
  }
  async json<T = any>(path: string, init?: Parameters<Session["req"]>[1]): Promise<{ status: number; data: T }> {
    const r = await this.req(path, init);
    const text = await r.text();
    let data: any = text;
    try { data = JSON.parse(text); } catch { /* binary or html */ }
    return { status: r.status, data };
  }
  async login(username: string, password: string) {
    return this.json("/api/auth/login", { json: { username, password } });
  }
}

// --- sample files with correct magic bytes ---
const pdfBytes = (label: string) => Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\n% ${label}\ntrailer<</Root 1 0 R>>\n%%EOF\n`);
const pngBytes = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082", "hex");
const docxLike = () => {
  // Minimal bytes that pass OOXML sniffing: ZIP local header + [Content_Types].xml + word/ entry names
  const parts = [Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(26), Buffer.from("[Content_Types].xml"), Buffer.from("...word/document.xml...")];
  return Buffer.concat(parts);
};
function fileOf(buf: Buffer, name: string, type: string) {
  return new File([new Uint8Array(buf)], name, { type });
}

/** Stages one file in chunks, like the browser does. Returns the failing response, or the stage id. */
async function stage(s: Session, file: File, opts: { skipLast?: boolean } = {}) {
  const init = await s.json("/api/uploads", { json: { filename: file.name, size: file.size } });
  if (init.status !== 201) return { ...init, stageId: null as string | null };
  const { stageId, chunkBytes, totalChunks } = init.data;
  for (let i = 0; i < totalChunks - (opts.skipLast ? 1 : 0); i++) {
    const c = await s.json(`/api/uploads/${stageId}?index=${i}`, { method: "PUT", raw: file.slice(i * chunkBytes, (i + 1) * chunkBytes) });
    if (c.status !== 200) return { ...c, stageId: null };
  }
  return { ...init, stageId: stageId as string | null };
}

const submit = (s: Session, title: string, stageIds: string[]) =>
  s.json("/api/documents", { json: {
    title, description: `Role test document ${title}`, referenceNo: `RT/${RUN}`, stageIds,
    // attempt to spoof server-controlled fields — must be ignored
    uploaderId: "00000000-0000-0000-0000-000000000000", documentNo: "AQR-1999-999999", createdAt: "1999-01-01",
  } });

async function upload(s: Session, title: string, files: File[]) {
  const ids: string[] = [];
  for (const f of files) {
    const st = await stage(s, f);
    if (!st.stageId) return st;
    ids.push(st.stageId);
  }
  return submit(s, title, ids);
}

async function findDocId(admin: Session, documentNo: string): Promise<string> {
  const r = await admin.json(`/api/documents?q=${encodeURIComponent(documentNo)}`);
  return r.data.items[0]?.id;
}

async function main() {
  if (!ADMIN_USER || !ADMIN_PW) throw new Error("Set ROLE_TEST_ADMIN_USERNAME and ROLE_TEST_ADMIN_PASSWORD");
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();

  // ------------------------------------------------------------------
  section("Setup: administrator login and test accounts");
  const admin = new Session("admin");
  let r = await admin.login(ADMIN_USER, ADMIN_PW);
  check("Admin can log in", r.status === 200, r);
  if (r.data.mustChangePassword) {
    const blocked = await admin.json("/api/documents");
    check("Password-change-required account is blocked from APIs", blocked.status === 403 && blocked.data.code === "PASSWORD_CHANGE_REQUIRED", blocked);
    const np = strongPw();
    r = await admin.json("/api/auth/change-password", { json: { currentPassword: ADMIN_PW, newPassword: np } });
    check("Admin changes initial password", r.status === 200, r);
    ADMIN_PW = np;
    console.log(`    (admin password changed for this test run; new password kept in memory only)`);
  }

  const accounts: Record<string, { username: string; password: string; s: Session; id?: string }> = {};
  const defs: [string, string, string, string][] = [
    ["secretary", "DIRECTOR", "SECRETARY", "Secretary Auqaf"],
    ["dirAdmin", "DIRECTOR", "DIRECTOR_ADMINISTRATION", "Director Administration"],
    ["dirState", "DIRECTOR", "DIRECTOR_STATE_AUQAF", "Director State Auqaf"],
    ["manager", "UPLOADER", "MANAGER", "Manager Estates"],
    ["staff", "UPLOADER", "STAFF", "Record Keeper"],
    ["staff2", "UPLOADER", "STAFF", "Clerk"],
  ];
  for (const [key, role, dt, desig] of defs) {
    const username = `rt-${key.toLowerCase()}-${RUN}`;
    const password = strongPw();
    const c = await admin.json("/api/users", { json: { fullName: `RT ${desig} ${RUN}`, designation: desig, designationType: dt, roleCode: role, username, password } });
    check(`Admin creates ${key} (${role})`, c.status === 201, c);
    const s = new Session(key);
    const l = await s.login(username, password);
    const np = strongPw();
    await s.json("/api/auth/change-password", { json: { currentPassword: password, newPassword: np } });
    accounts[key] = { username, password: np, s, id: c.data.id };
    check(`${key} logs in`, l.status === 200);
  }
  const bad = await admin.json("/api/users", { json: { fullName: "Bad", designation: "x", designationType: "STAFF", roleCode: "DIRECTOR", username: `rt-bad-${RUN}`, password: strongPw() } });
  check("Designation/role mismatch rejected", bad.status === 400);

  const mk = (n: string, designationType: string, roleCode: string, extra = {}) => admin.json("/api/users", { json: { fullName: `RT Id ${n}`, designation: "Id test", designationType, roleCode, username: `rt-id${n}-${RUN}`, password: "1234", ...extra } });
  const many = await Promise.all([1, 2, 3, 4, 5].map((n) => mk(String(n), "STAFF", "UPLOADER")));
  const ids = many.map((m) => m.data.employeeId as string);
  check("Employee IDs are automatic and match the user type", many.every((m) => m.status === 201) && ids.every((i) => /^AQR-STF-\d{3,}$/.test(i)), many);
  check("Users created at the same moment get different IDs", new Set(ids).size === 5, ids);
  const nums = ids.map((i) => Number(i.slice(8))).sort((a, b) => a - b);
  check("Employee IDs count up without gaps", nums[4] - nums[0] === 4, ids);
  const typed = await mk("typed", "MANAGER", "UPLOADER", { employeeId: "MY-OWN-ID" });
  check("A typed Employee ID is ignored", typed.status === 201 && /^AQR-MGR-\d{3,}$/.test(typed.data.employeeId), typed);
  await admin.json(`/api/users/${typed.data.id}`, { method: "PATCH", json: { employeeId: "MY-OWN-ID", fullName: "RT Id Renamed" } });
  const after = await admin.json("/api/users?q=" + `rt-idtyped-${RUN}`);
  check("An Employee ID cannot be changed later", after.data[0]?.fullName === "RT Id Renamed" && after.data[0]?.employeeId === typed.data.employeeId, after);

  const { manager, staff, staff2, secretary, dirAdmin, dirState } = Object.fromEntries(Object.entries(accounts).map(([k, v]) => [k, v.s])) as Record<string, Session>;

  // ------------------------------------------------------------------
  section("Uploads (single, multiple, mixed formats) and validation");
  const mUp = await upload(manager, `RT Manager Order ${RUN}`, [fileOf(pdfBytes("manager"), "order.pdf", "application/pdf")]);
  check("Manager uploads a PDF", mUp.status === 201, mUp);
  check("Document ID format AQR-YYYY-NNNNNN", /^AQR-\d{4}-\d{6}$/.test(mUp.data.documents?.[0]?.documentNo ?? ""));
  check("Spoofed documentNo ignored", mUp.data.documents?.[0]?.documentNo !== "AQR-1999-999999");
  const sUp = await upload(staff, `RT Staff Mixed ${RUN}`, [fileOf(pngBytes, "scan.png", "image/png"), fileOf(docxLike(), "letter.docx", "application/octet-stream")]);
  check("Staff uploads mixed formats in one submission", sUp.status === 201 && sUp.data.documents?.length === 2, sUp);
  const s2Up = await upload(staff2, `RT Staff2 Memo ${RUN}`, [fileOf(pdfBytes("staff2"), "memo.pdf", "application/pdf")]);
  check("Second staff uploads", s2Up.status === 201);

  const fake = await upload(staff, `RT Fake ${RUN}`, [fileOf(Buffer.from("MZ this is not a pdf"), "evil.pdf", "application/pdf")]);
  check("Content mismatch (.pdf that is not a PDF) rejected", fake.status === 400, fake);
  const exe = await upload(staff, `RT Exe ${RUN}`, [fileOf(Buffer.from("MZ..."), "tool.exe", "application/octet-stream")]);
  check("Disallowed extension (.exe) rejected", exe.status === 400);
  const zip = await upload(staff, `RT Zip ${RUN}`, [fileOf(Buffer.from([0x50, 0x4b, 0x05, 0x06, ...new Array(18).fill(0)]), "a.zip", "application/zip")]);
  check("ZIP rejected while not enabled by administrator", zip.status === 400);

  section("Chunked uploads: ownership and completeness");
  const mine = await stage(manager, fileOf(pdfBytes("private"), "private.pdf", "application/pdf"));
  r = await submit(staff, `RT Stolen ${RUN}`, [mine.stageId!]);
  check("Cannot submit another user's staged file", r.status === 404, r);
  r = await staff.json(`/api/uploads/${mine.stageId}?index=0`, { method: "PUT", raw: new Blob(["x"]) });
  check("Cannot overwrite another user's chunk", r.status === 404, r);
  r = await manager.json(`/api/uploads/${mine.stageId}`);
  check("Staged files cannot be read back", r.status === 405, r.status);
  r = await manager.json(`/api/uploads/${mine.stageId}?index=5`, { method: "PUT", raw: new Blob(["x"]) });
  check("Out-of-range chunk rejected", r.status === 400);
  r = await manager.json(`/api/uploads/${mine.stageId}?index=0`, { method: "PUT", raw: new Blob([new Uint8Array(3 * 1024 * 1024 + 1)]) });
  check("Oversized chunk rejected", r.status === 400);
  const big = Buffer.concat([pdfBytes("big"), randomBytes(7 * 1024 * 1024)]);
  const partial = await stage(admin, fileOf(big, "big.pdf", "application/pdf"), { skipLast: true });
  r = await submit(admin, `RT Partial ${RUN}`, [partial.stageId!]);
  check("Incomplete upload rejected", r.status === 400, r);
  const bigUp = await upload(admin, `RT Big ${RUN}`, [fileOf(big, "big.pdf", "application/pdf")]);
  check("7 MB file uploads in several chunks", bigUp.status === 201, bigUp);
  const bigFile = await admin.req(`/api/documents/${await findDocId(admin, bigUp.data.documents[0].documentNo)}/file`);
  check("7 MB file downloads byte-for-byte", bigFile.status === 200 && Buffer.from(await bigFile.arrayBuffer()).equals(big));
  check("Submitted files are cleared from staging", (await submit(manager, `RT Manager Private ${RUN}`, [mine.stageId!])).status === 201 && (await submit(manager, `RT Again ${RUN}`, [mine.stageId!])).status === 404);

  const managerDocNo = mUp.data.documents[0].documentNo;
  const staffDocNo = sUp.data.documents[0].documentNo;
  const staff2DocNo = s2Up.data.documents[0].documentNo;
  const managerDocId = await findDocId(admin, managerDocNo);
  const staffDocId = await findDocId(admin, staffDocNo);
  const staff2DocId = await findDocId(admin, staff2DocNo);


  // ------------------------------------------------------------------
  section("Test Case 1 — Zonal Administrator has complete access");
  r = await admin.json(`/api/documents?q=${RUN}&pageSize=100`);
  check("Admin sees all uploads from every user", r.status === 200 && r.data.total >= 4, r.data.total);
  r = await admin.json(`/api/documents/${staffDocId}`);
  check("Admin views full metadata", r.status === 200 && r.data.document.uploader && Array.isArray(r.data.audit));
  check("Uploader identity set server-side (not spoofed)", r.data.document.uploader.id === accounts.staff.id);
  let f = await admin.req(`/api/documents/${managerDocId}/file?mode=inline`);
  check("Admin previews file", f.status === 200 && f.headers.get("content-disposition")?.startsWith("inline") === true);
  const adminBytes = Buffer.from(await f.arrayBuffer());
  check("Original bytes preserved exactly", adminBytes.equals(pdfBytes("manager")));
  check("File responses are not cacheable", (f.headers.get("cache-control") ?? "").includes("no-store"));
  f = await admin.req(`/api/documents/${staffDocId}/file`);
  check("Admin downloads file", f.status === 200 && f.headers.get("content-disposition")?.startsWith("attachment") === true);
  for (const p of ["/api/users", "/api/audit", "/api/audit?kind=admin", "/api/dashboard", "/api/settings"]) {
    r = await admin.json(p);
    check(`Admin can GET ${p}`, r.status === 200);
  }
  f = await admin.req(`/api/reports/export?format=xlsx&q=${RUN}`);
  check("Admin exports Excel register", f.status === 200 && (f.headers.get("content-type") ?? "").includes("spreadsheet"));
  f = await admin.req(`/api/reports/export?format=pdf&q=${RUN}`);
  check("Admin exports PDF register", f.status === 200 && (await f.arrayBuffer()).byteLength > 500);
  r = await admin.json(`/api/documents/${staffDocId}`, { method: "PATCH", json: { remarks: "edited by admin" } });
  check("Admin edits metadata", r.status === 200);

  // ------------------------------------------------------------------
  section("Workflow: signing requires approval first");
  r = await admin.json(`/api/documents/${managerDocId}/workflow`, { json: { action: "SIGN" } });
  check("Cannot sign before approval", r.status === 400);
  for (const d of [secretary, dirAdmin, dirState]) {
    r = await d.json(`/api/documents?q=${RUN}`);
    check(`${d.label}: nothing visible before signing`, r.status === 200 && r.data.total === 0, r.data.total);
  }
  r = await admin.json(`/api/documents/${managerDocId}/workflow`, { json: { action: "UNDER_REVIEW" } });
  check("Admin marks under review", r.status === 200);
  r = await admin.json(`/api/documents/${managerDocId}/workflow`, { json: { action: "APPROVE", remarks: "ok" } });
  check("Admin approves", r.status === 200);
  r = await secretary.json(`/api/documents?q=${RUN}`);
  check("Approved-but-unsigned document still hidden from Directors", r.data.total === 0);
  r = await admin.json(`/api/documents/${managerDocId}/workflow`, { json: { action: "SIGN", remarks: "Approved for circulation" } });
  check("Admin marks as signed (approval event ID issued)", r.status === 200 && /^SIG-\d{4}-\d{6}$/.test(r.data.eventId ?? ""), r);
  r = await admin.json(`/api/documents/${staff2DocId}/workflow`, { json: { action: "REJECT" } });
  check("Reject without remarks refused", r.status === 400);
  r = await admin.json(`/api/documents/${staff2DocId}/workflow`, { json: { action: "REJECT", remarks: "Illegible scan, please re-upload" } });
  check("Admin rejects with remarks", r.status === 200);

  // ------------------------------------------------------------------
  for (const [tc, d] of [["2 — Secretary", secretary], ["3 — Director Administration", dirAdmin], ["4 — Director State Auqaf", dirState]] as const) {
    section(`Test Case ${tc}: only signed documents visible`);
    r = await d.json(`/api/documents?q=${RUN}&status=PENDING_REVIEW`);
    check("List shows only the signed document (status param cannot widen)", r.status === 200 && r.data.total === 1 && r.data.items[0].documentNo === managerDocNo, r.data);
    check("Every listed item is SIGNED", r.data.items.every((i: any) => i.status === "SIGNED"));
    r = await d.json(`/api/documents/${managerDocId}`);
    check("Can view signed metadata + signature status", r.status === 200 && r.data.document.signings[0]?.signerName);
    f = await d.req(`/api/documents/${managerDocId}/file?mode=inline`);
    check("Can preview signed document", f.status === 200);
    f = await d.req(`/api/documents/${managerDocId}/file`);
    check("Can download signed document", f.status === 200 && Buffer.from(await f.arrayBuffer()).equals(pdfBytes("manager")));
    r = await d.json(`/api/documents/${staffDocId}`);
    check("Pending document metadata → not found", r.status === 404);
    r = await d.json(`/api/documents/${staff2DocId}`);
    check("Rejected document metadata → not found", r.status === 404);
    for (const p of ["/api/users", "/api/audit", "/api/my-uploads", "/api/reports/export"]) {
      r = await d.json(p);
      check(`Denied GET ${p}`, r.status === 403);
    }
    r = await upload(d, "director upload", [fileOf(pdfBytes("d"), "d.pdf", "application/pdf")]);
    check("Cannot start an upload", r.status === 403);
    r = await submit(d, "director upload", ["00000000-0000-4000-8000-000000000000"]);
    check("Cannot submit a document", r.status === 403);
    r = await d.json(`/api/documents/${managerDocId}`, { method: "PATCH", json: { title: "hacked" } });
    check("Cannot edit", r.status === 403);
    r = await d.json(`/api/documents/${managerDocId}/workflow`, { json: { action: "DELETE", remarks: "nope" } });
    check("Cannot delete", r.status === 403);
    r = await d.json(`/api/users`, { json: { fullName: "x" } });
    check("Cannot manage users", r.status === 403);
  }

  // ------------------------------------------------------------------
  section("Test Case 8 — Director opening an unsigned document via direct file URL");
  for (const d of [secretary, dirAdmin, dirState]) {
    f = await d.req(`/api/documents/${staffDocId}/file?mode=inline`);
    check(`${d.label}: unsigned file preview denied`, f.status === 403);
    f = await d.req(`/api/documents/${staffDocId}/file`);
    check(`${d.label}: unsigned file download denied`, f.status === 403);
  }

  // ------------------------------------------------------------------
  for (const [tc, s, own, other] of [["5 — Manager", manager, managerDocNo, staffDocId], ["6 — Staff", staff, staffDocNo, managerDocId]] as const) {
    section(`Test Case ${tc}: upload + own history only, no file access`);
    r = await s.json("/api/my-uploads");
    check("Sees own upload history", r.status === 200 && r.data.items.some((i: any) => i.documentNo === own));
    check("History contains ONLY own documents", r.data.items.every((i: any) => i.title.includes(s === manager ? "Manager" : "Staff")), r.data.items.map((i: any) => i.title));
    check("History exposes no file ids, keys or URLs", !JSON.stringify(r.data).match(/storage|documents\/\d{4}\/|"id":|sha256|\/api\/documents/));
    check("Stats are own counts", r.data.stats.total === r.data.total);
    r = await s.json(`/api/documents?q=${RUN}`);
    check("Cannot list documents", r.status === 403);
    const ownId = s === manager ? managerDocId : staffDocId;
    r = await s.json(`/api/documents/${ownId}`);
    check("Cannot open even own document metadata", r.status === 403);
    f = await s.req(`/api/documents/${ownId}/file?mode=inline`);
    check("Cannot preview own file", f.status === 403);
    f = await s.req(`/api/documents/${ownId}/file`);
    check("Cannot download own file", f.status === 403);
    r = await s.json(`/api/documents/${ownId}`, { method: "PATCH", json: { title: "changed" } });
    check("Cannot edit submitted document", r.status === 403);
    r = await s.json(`/api/documents/${ownId}/workflow`, { json: { action: "DELETE", remarks: "withdraw" } });
    check("Cannot delete submitted document", r.status === 403);
    for (const p of ["/api/users", "/api/audit", "/api/reports/export?format=xlsx"]) {
      r = await s.json(p);
      check(`Denied GET ${p}`, r.status === 403);
    }
    void other;
  }
  r = await staff2.json("/api/my-uploads?status=rejected");
  check("Staff sees own rejection status + remarks", r.data.items[0]?.status === "REJECTED" && r.data.items[0]?.rejectionRemarks?.includes("Illegible"));
  r = await manager.json("/api/my-uploads");
  check("Signed status shown to uploader without exposing signing details", r.data.items.find((i: any) => i.documentNo === managerDocNo)?.status === "APPROVED" && !JSON.stringify(r.data).includes("SIG-"));

  // ------------------------------------------------------------------
  section("Test Case 7 — Accessing another employee's history by changing URL/API");
  r = await staff.json(`/api/my-uploads?userId=${accounts.manager.id}&uploaderId=${accounts.manager.id}`);
  check("userId/uploaderId parameters ignored — still only own records", r.status === 200 && !r.data.items.some((i: any) => i.documentNo === managerDocNo));
  r = await staff.json(`/api/documents?uploaderId=${accounts.manager.id}`);
  check("Staff cannot query another uploader's documents", r.status === 403);
  r = await staff.json(`/api/documents/${managerDocId}`);
  check("Staff cannot open another employee's document by ID", r.status === 403);
  const page = await staff.req(`/documents/${managerDocId}`);
  const pageBody = await page.text();
  check("Staff page request for a document is redirected away", [302, 303, 307].includes(page.status), page.status);
  check("Staff page response contains no document data", !pageBody.includes(managerDocNo) && !pageBody.includes("RT Manager Order"));

  // ------------------------------------------------------------------
  section("Test Case 9 — Staff opening ANY document via direct file URL");
  for (const id of [managerDocId, staffDocId, staff2DocId]) {
    f = await staff.req(`/api/documents/${id}/file`);
    check(`Staff denied file ${id.slice(0, 8)}`, f.status === 403);
  }
  f = await staff.req(`/api/documents/not-a-uuid/file`);
  check("Malformed id denied", f.status === 403);
  const anon = new Session("anon");
  f = await anon.req(`/api/documents/${managerDocId}/file`);
  check("Unauthenticated file access denied", f.status === 401);

  // ------------------------------------------------------------------
  section("Replacing a signed file revokes Director access until re-signed");
  const v2 = await stage(admin, fileOf(pdfBytes("manager-v2"), "order-v2.pdf", "application/pdf"));
  r = await manager.json(`/api/documents/${managerDocId}/replace`, { json: { stageId: v2.stageId, reason: "not allowed" } });
  check("Uploader cannot replace a file", r.status === 403, r);
  r = await admin.json(`/api/documents/${managerDocId}/replace`, { json: { stageId: v2.stageId, reason: "Corrected scan" } });
  check("Admin replaces file (version 2)", r.status === 200 && r.data.versionNo === 2 && r.data.signatureRevoked === true, r);
  r = await secretary.json(`/api/documents?q=${RUN}`);
  check("Directors lose access after replacement", r.data.total === 0);
  await admin.json(`/api/documents/${managerDocId}/workflow`, { json: { action: "SIGN", remarks: "re-signed v2" } });
  f = await secretary.req(`/api/documents/${managerDocId}/file`);
  check("After re-signing Directors get version 2", f.status === 200 && Buffer.from(await f.arrayBuffer()).equals(pdfBytes("manager-v2")));
  const hist = await admin.json(`/api/documents/${managerDocId}`);
  const v1 = hist.data.document.versions.find((v: any) => v.versionNo === 1);
  f = await secretary.req(`/api/documents/${managerDocId}/file?version=${v1.id}`);
  check("Directors cannot fetch the older (unsigned) version", f.status === 403);
  f = await admin.req(`/api/documents/${managerDocId}/file?version=${v1.id}`);
  check("Admin retrieves original version 1 (preserved)", f.status === 200 && Buffer.from(await f.arrayBuffer()).equals(pdfBytes("manager")));
  r = await admin.json(`/api/documents/${managerDocId}/workflow`, { json: { action: "SET_VISIBILITY", visible: false } });
  r = await dirAdmin.json(`/api/documents?q=${RUN}`);
  check("Admin can hide a signed document from Directors", r.data.total === 0);
  await admin.json(`/api/documents/${managerDocId}/workflow`, { json: { action: "SET_VISIBILITY", visible: true } });

  // ------------------------------------------------------------------
  section("Test Case 10 — Soft delete keeps audit history");
  const auditBefore = await admin.json(`/api/audit?documentId=${managerDocId}`);
  r = await admin.json(`/api/documents/${managerDocId}/workflow`, { json: { action: "DELETE" } });
  check("Delete without reason refused", r.status === 400);
  r = await admin.json(`/api/documents/${managerDocId}/workflow`, { json: { action: "DELETE", remarks: "Duplicate entry" } });
  check("Admin soft-deletes", r.status === 200);
  r = await admin.json(`/api/documents?q=${managerDocNo}`);
  check("Deleted document removed from active list", r.data.total === 0);
  r = await admin.json(`/api/documents?q=${managerDocNo}&status=DELETED`);
  check("Deleted document listed under Deleted (recoverable)", r.data.total === 1);
  r = await secretary.json(`/api/documents?q=${RUN}`);
  check("Deleted signed document hidden from Directors", r.data.total === 0);
  f = await secretary.req(`/api/documents/${managerDocId}/file`);
  check("Deleted document file denied to Directors", f.status === 403);
  const auditAfter = await admin.json(`/api/audit?documentId=${managerDocId}`);
  check("Audit history intact and DELETE recorded", auditAfter.data.total > auditBefore.data.total && auditAfter.data.rows.some((x: any) => x.action === "DELETE"));
  r = await admin.json(`/api/documents/${managerDocId}/workflow`, { json: { action: "RESTORE" } });
  check("Admin restores the document", r.status === 200);
  r = await secretary.json(`/api/documents?q=${RUN}`);
  check("Restored signed document visible to Directors again", r.data.total === 1);

  // ------------------------------------------------------------------
  section("Database-level protections (RLS, immutable audit) — app role");
  const asRole = async (role: string, userId: string | undefined, sql: string, params: unknown[] = []) => {
    await db.query("BEGIN");
    try {
      await db.query("SELECT set_config('app.role', $1, true), set_config('app.user_id', $2, true)", [role, userId ?? ""]);
      const res = await db.query(sql, params);
      await db.query("COMMIT");
      return { rows: res.rows, error: null as string | null };
    } catch (e) {
      await db.query("ROLLBACK");
      return { rows: [], error: (e as Error).message };
    }
  };
  let q = await asRole("UPLOADER", accounts.staff.id, "SELECT count(*)::int AS n FROM document_versions");
  check("RLS: uploader cannot read ANY document_versions row (storage keys)", q.rows[0]?.n === 0, q);
  q = await asRole("UPLOADER", accounts.staff.id, "SELECT count(*)::int AS n FROM documents WHERE uploader_id <> $1", [accounts.staff.id]);
  check("RLS: uploader cannot read other users' documents", q.rows[0]?.n === 0);
  q = await asRole("UPLOADER", accounts.staff.id, "SELECT count(*)::int AS n FROM upload_history WHERE user_id <> $1", [accounts.staff.id]);
  check("RLS: uploader cannot read other users' upload history", q.rows[0]?.n === 0);
  const upd = await asRole("UPLOADER", accounts.staff.id, "UPDATE documents SET title = 'x' WHERE uploader_id = $1 RETURNING id", [accounts.staff.id]);
  check("RLS: uploader UPDATE affects 0 rows", upd.rows.length === 0);
  q = await asRole("DIRECTOR", accounts.secretary.id, "SELECT count(*)::int AS n FROM documents WHERE status <> 'SIGNED' OR deleted_at IS NOT NULL");
  check("RLS: director cannot read unsigned/deleted documents", q.rows[0]?.n === 0);
  q = await asRole("DIRECTOR", accounts.secretary.id, "SELECT count(*)::int AS n FROM upload_history");
  check("RLS: director cannot read staff upload history", q.rows[0]?.n === 0);
  q = await asRole("DIRECTOR", accounts.secretary.id, "SELECT count(*)::int AS n FROM document_audit_logs");
  check("RLS: director cannot read audit logs", q.rows[0]?.n === 0);
  q = await asRole("NONE", undefined, "SELECT count(*)::int AS n FROM documents");
  check("RLS: no context → no rows", q.rows[0]?.n === 0);
  q = await asRole("SUPER_ADMIN", undefined, "UPDATE document_audit_logs SET action = 'TAMPER' WHERE id = (SELECT max(id) FROM document_audit_logs)");
  check("Audit logs cannot be updated, even with admin context", q.error !== null, q.error);
  q = await asRole("SUPER_ADMIN", undefined, "DELETE FROM admin_audit_logs WHERE id = (SELECT max(id) FROM admin_audit_logs)");
  check("Audit logs cannot be deleted, even with admin context", q.error !== null, q.error);
  q = await asRole("SUPER_ADMIN", undefined, "DELETE FROM documents WHERE document_no = $1", [managerDocNo]);
  check("Documents cannot be hard-deleted by the app role", q.error !== null, q.error);

  // ------------------------------------------------------------------
  q = await asRole("SUPER_ADMIN", undefined, "SELECT count(*)::int AS n FROM integration_secrets");
  check("RLS: Google Drive token unreadable even in admin context", q.rows[0]?.n === 0, q);
  const spare = await stage(manager, fileOf(pdfBytes("rls"), "rls.pdf", "application/pdf"));
  q = await asRole("UPLOADER", accounts.staff.id, "SELECT count(*)::int AS n FROM upload_chunks WHERE stage_id = $1", [spare.stageId]);
  check("RLS: staff cannot read another user's upload chunks", q.rows[0]?.n === 0, q);
  q = await asRole("UPLOADER", accounts.manager.id, "SELECT count(*)::int AS n FROM upload_chunks WHERE stage_id = $1", [spare.stageId]);
  check("RLS: (control) the chunk exists for its owner", q.rows[0]?.n === 1, q);

  // ------------------------------------------------------------------
  section("Storage panel and Google Drive connection");
  r = await admin.json("/api/storage");
  check("Admin sees storage for all documents", r.status === 200 && r.data.scopeLabel === "All documents", r);
  r = await secretary.json("/api/storage");
  check("Secretary sees signed-only totals", r.status === 200 && r.data.scopeLabel === "Signed documents", r);
  r = await manager.json("/api/storage");
  check("Manager sees own-upload totals", r.status === 200 && r.data.scopeLabel === "Your uploads" && !JSON.stringify(r.data).includes("RT "), r);
  for (const s of [staff, dirAdmin, dirState]) check(`${s.label}: storage panel denied`, (await s.json("/api/storage")).status === 403);
  for (const s of [secretary, manager, staff]) {
    check(`${s.label}: cannot connect Google Drive`, (await s.req("/api/google/connect")).status === 403);
    check(`${s.label}: cannot disconnect Google Drive`, (await s.json("/api/google/disconnect", { method: "POST" })).status === 403);
    check(`${s.label}: settings page redirected`, [302, 303, 307].includes((await s.req("/settings")).status));
  }
  check("Forged Google callback rejected", (await (await new Session("anon").req("/api/google/callback?code=x&state=forged")).text()).includes("Could not connect"));
  const settingsHtml = await (await admin.req("/settings?drive=error&msg=" + encodeURIComponent("<script>alert(1)</script>"))).text();
  check("Admin settings page shows the Google Drive card", settingsHtml.includes("Google Drive") && settingsHtml.includes("Not connected"));
  check("Callback message is HTML-escaped", !settingsHtml.includes("<script>alert(1)"));

  // ------------------------------------------------------------------
  section("Security controls");
  r = await admin.json("/api/categories", { json: { name: `RT ${RUN}`, code: `RT${RUN}`.toUpperCase().slice(0, 20) }, origin: "https://evil.example" });
  check("CSRF: cross-origin POST blocked", r.status === 403);
  r = await admin.json("/api/categories", { json: { name: `RT ${RUN}`, code: "X" }, origin: null });
  check("CSRF: POST without Origin blocked", r.status === 403);
  const me = await admin.json("/api/users?q=" + ADMIN_USER);
  const adminId = me.data.find((u: any) => u.username === ADMIN_USER)?.id;
  r = await admin.json(`/api/users/${adminId}`, { method: "PATCH", json: { roleCode: "UPLOADER" } });
  check("Admin cannot change own role", r.status === 403);
  r = await admin.json(`/api/users/${adminId}`, { method: "PATCH", json: { isActive: false } });
  check("Admin cannot deactivate self", r.status === 403);
  const victim = accounts.staff2;
  const lock = new Session("lock");
  let last = 0;
  for (let i = 0; i < 6; i++) last = (await lock.login(victim.username, "wrong-Password1!")).status;
  check("Account locks after repeated failures", last === 423, last);
  r = await lock.login(victim.username, victim.password);
  check("Correct password refused while locked", r.status === 423);
  r = await admin.json(`/api/users/${victim.id}`, { method: "PATCH", json: { unlock: true } });
  check("Admin unlocks account", r.status === 200);
  r = await admin.json(`/api/users/${accounts.dirState.id}`, { method: "PATCH", json: { isActive: false } });
  r = await dirState.json(`/api/documents`);
  check("Deactivation ends active sessions immediately", r.status === 401);

  section("Password requests, simple passwords, keep me signed in");
  r = await anon.json("/api/auth/forgot-password", { json: { username: accounts.manager.username } });
  const unknown = await anon.json("/api/auth/forgot-password", { json: { username: `nobody-${RUN}` } });
  check("Forgot-password reply is identical for unknown usernames", r.status === 200 && unknown.status === 200 && JSON.stringify(r.data) === JSON.stringify(unknown.data));
  await anon.json("/api/auth/forgot-password", { json: { username: accounts.manager.username } });
  const mine2 = async () => (await admin.json("/api/password-requests")).data.filter((x: any) => x.userId === accounts.manager.id).length;
  check("Admin is notified once per user", (await mine2()) === 1);
  check("Admin dashboard shows the request", (await (await admin.req("/dashboard")).text()).includes("Password requests"));
  for (const s of [secretary, manager, staff]) {
    check(`${s.label}: cannot see password requests`, (await s.json("/api/password-requests")).status === 403);
    check(`${s.label}: cannot dismiss password requests`, (await s.json("/api/password-requests", { json: { userId: accounts.manager.id } })).status === 403);
    check(`${s.label}: cannot set another user's password`, (await s.json(`/api/users/${accounts.staff2.id}/reset-password`, { json: { password: "1234" } })).status === 403);
  }
  check("Anonymous cannot set a password", (await anon.json(`/api/users/${accounts.manager.id}/reset-password`, { json: { password: "1234" } })).status === 401);
  q = await asRole("UPLOADER", accounts.manager.id, "SELECT count(*)::int AS n FROM password_requests");
  check("RLS: uploader cannot read password requests", q.rows[0]?.n === 0, q);
  await admin.json("/api/password-requests", { json: { userId: accounts.manager.id } });
  check("Admin can ignore a request", (await mine2()) === 0);
  await anon.json("/api/auth/forgot-password", { json: { username: accounts.manager.username } });
  r = await admin.json(`/api/users/${accounts.manager.id}/reset-password`, { json: { password: "1234" } });
  check("Admin sets a simple password", r.status === 200, r);
  check("Setting a password clears the request", (await mine2()) === 0);
  check("New password ends the user's old sessions", (await manager.json("/api/my-uploads")).status === 401);
  check("Old password no longer works", (await new Session("old").login(accounts.manager.username, accounts.manager.password)).status === 401);
  r = await manager.login(accounts.manager.username, "1234");
  check("User signs in with the given password and is not forced to change it", r.status === 200 && r.data.mustChangePassword === false && (await manager.json("/api/my-uploads")).status === 200, r);
  check("Password never appears in the audit log", !JSON.stringify((await admin.json("/api/audit?kind=admin&action=PASSWORD_SET_BY_ADMIN")).data).includes("1234\""));
  r = await admin.json("/api/users", { json: { fullName: "RT Weak Admin", designation: "ZA", designationType: "ZONAL_ADMINISTRATOR", roleCode: "SUPER_ADMIN", username: `rt-wa-${RUN}`, password: "1234" } });
  check("Administrator accounts still need a strong password", r.status === 400, r);
  r = await admin.json(`/api/users/${accounts.staff.id}`, { method: "PATCH", json: { roleCode: "SUPER_ADMIN", designationType: "ZONAL_ADMINISTRATOR" } });
  check("A simple-password user cannot be promoted to administrator", r.status === 400, r);
  const age = async (s: Session, remember: boolean) => {
    const l = await s.req("/api/auth/login", { json: { username: accounts.manager.username, password: "1234", remember } });
    const days = (new Date(/expires=([^;]+)/i.exec(l.headers.get("set-cookie") ?? "")?.[1] ?? 0).getTime() - Date.now()) / 86400_000;
    // simulate two idle hours
    await asRole("SYSTEM", undefined, "UPDATE sessions SET last_seen_at = now() - interval '2 hours' WHERE user_id = $1 AND remember = $2 AND revoked_at IS NULL", [accounts.manager.id, remember]);
    return { days, status: (await s.json("/api/auth/me")).status };
  };
  const kept = await age(new Session("kept"), true);
  check("Keep me signed in: lasts 30 days and survives inactivity", kept.days > 29 && kept.days < 31 && kept.status === 200, kept);
  const normal = await age(new Session("normal"), false);
  check("Normal sign-in still expires after inactivity", normal.days < 1 && normal.status === 401, normal);
  const logs = await admin.json("/api/audit?kind=admin&action=LOGIN_FAILED");
  check("Failed logins are audited", logs.data.total > 0);
  const denied = await admin.json("/api/audit?action=FILE_ACCESS_DENIED");
  check("Denied file access attempts are audited", denied.data.total > 0);

  await db.end();
  console.log(`\n${"=".repeat(60)}\nRESULT: ${passed} passed, ${failed} failed`);
  if (failed) { console.log("Failures:\n - " + failures.join("\n - ")); process.exit(1); }
}

main().catch((e) => { console.error(e); process.exit(1); });
