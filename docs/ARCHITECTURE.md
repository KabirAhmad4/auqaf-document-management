# AUQAF RAWALPINDI – DIGITAL DOCUMENT MANAGEMENT SYSTEM
## Architecture, Database Schema, Permission Matrix & Technology Stack

Auqaf & Religious Affairs Department – Rawalpindi Zone, Government of the Punjab.

---

## 1. Technology stack

| Layer | Choice | Why |
|---|---|---|
| Web framework | **Next.js 15 (App Router) + TypeScript** | Server components and route handlers keep all data access on the server; one deployable unit. |
| Database | **PostgreSQL 15+** | Relational integrity, row-level security (RLS), `timestamptz`, full-text-ready. |
| ORM | **Prisma 6** | Typed queries; raw SQL used for RLS context, counters and security policies. |
| File storage | **Google Drive** (OAuth `drive.file` scope, refresh token encrypted with `APP_SECRET`) by default; Cloudflare R2 or any S3-compatible store by changing env vars | Free hosting option. Files are never public: every download streams through the server. A `local` driver exists for development only. |
| Malware scanning | **ClamAV (clamd)** over TCP `INSTREAM` | Open source, can run as a sidecar container on the same host. |
| Auth | Own session system: bcrypt (cost 12) password hashes, random 256-bit session tokens stored as SHA-256 hashes, `HttpOnly; Secure; SameSite=Strict` cookie | No third-party identity provider needed; fully auditable. |
| Charts | Recharts | Dashboard graphs. |
| Exports | ExcelJS (`.xlsx`), pdf-lib (PDF register) | Pure JS, no native dependencies. |
| PWA | Web manifest + minimal service worker that **never caches documents or API responses** | Installable on phones/desktops without leaking files into device caches. |
| i18n | Dictionary-based `t()` with `dir` attribute support | English and Urdu (`ur`, RTL). The shell, login, upload form, dashboard titles and storage page are translated; other pages are English only. |
| Timezone | All timestamps stored as UTC `timestamptz`, always **displayed and bucketed in Asia/Karachi** | |

---

## 2. System architecture

```
 Browser / PWA  ──HTTPS──►  Next.js server (Node)
   (no direct storage           │
    access, ever)               ├─ middleware.ts : security headers, CSRF origin check
                                ├─ Route handlers /api/*  ─┐
                                ├─ Server-rendered pages  ─┤
                                │                          ▼
                                │                 Service layer (src/server/*)
                                │                  • requireUser() / session validation
                                │                  • RBAC policy (src/lib/rbac.ts)
                                │                  • audit logging (append-only)
                                │                          │
                                │     withRls(user)  ──────┼──► PostgreSQL (app role, RLS FORCED)
                                │     SET LOCAL app.user_id / app.role
                                │                          │
                                │     file bytes ──────────┼──► ClamAV (scan) ──► Cloudflare R2 (private bucket)
                                │                          │
                                └─ File download/preview is STREAMED through
                                   /api/documents/:id/file after authorization;
                                   no public or long-lived storage URLs exist.
```

### Three layers of authorization (defence in depth)

1. **UI** – menu items and buttons are shown only when the role permits (convenience only).
2. **Service/API layer** – every route calls `requireUser()` and an explicit permission check (`can(user, 'document.download')`) and filters queries by role (e.g. uploaders always `WHERE uploader_id = me`).
3. **Database layer** – PostgreSQL RLS policies, keyed on `app.user_id`/`app.role` set per transaction. Even if an application query forgets a filter:
   * an **Uploader** physically cannot read anyone else's documents or upload history, and **cannot read `document_versions` at all** (insert-only) — so storage keys are never reachable by that role;
   * a **Directorial Viewer** can only read documents where `status = 'SIGNED' AND deleted_at IS NULL AND director_visible`, and only the signed file version;
   * **audit tables** reject `UPDATE`/`DELETE` for every role via privileges *and* a trigger.

### Document workflow (state machine)

```
 upload ─► PENDING_REVIEW ─► UNDER_REVIEW ─► APPROVED ─► SIGNED ──► ARCHIVED
                 │                 │             │          │
                 └──── REJECTED ◄──┘◄────────────┘          └─ (replace file ⇒ back to APPROVED; must be re-signed)
 Soft delete (any state, admin only) ⇒ deleted_at set; restorable; audit retained.
```

Only `SIGNED` + not deleted + `director_visible = true` documents are visible to Directors.
"Mark as Signed" is recorded as an **authenticated approval event** (signing record with official's name, designation, timestamp, remarks, version and event ID). It is **not** a cryptographic digital signature; a PKI/e-signature service can be integrated later (see §7).

### File handling

1. Upload arrives as multipart at `/api/documents` (authenticated, CSRF-checked).
2. Size checked against the admin-configured limit; extension checked against the admin-configured allow-list.
3. **Content sniffing** (magic bytes) must match the extension family (PDF, PNG, JPEG, WEBP, TIFF, OLE2 for legacy Office, OOXML/ZIP for modern Office, UTF-8 text for TXT/CSV). Mismatch ⇒ rejected.
4. ZIP archives are accepted only if enabled by the Zonal Administrator, are **never extracted** server-side, and are scanned by ClamAV.
5. SHA-256 computed; file scanned by ClamAV. Infected ⇒ rejected and logged. If the scanner is unavailable the upload is rejected when `MALWARE_SCAN_REQUIRED=true` (recommended for production).
6. Bytes stored unmodified in the private bucket under an opaque key `documents/<yyyy>/<uuid>/<versionUuid>` with the original filename kept only in metadata.
7. Downloads/previews stream through the server with `Content-Disposition`, `X-Content-Type-Options: nosniff`, and `Cache-Control: no-store`. Inline preview is limited to PDF and images; other formats are download-only.

---

## 3. Database schema (PostgreSQL)

All tables use UUID primary keys and `timestamptz`. Snake-case names below are the real table/column names.

| Table | Purpose | Key columns / constraints |
|---|---|---|
| `roles` | The three permission groups | `code` PK (`SUPER_ADMIN`, `DIRECTOR`, `UPLOADER`), `name`, `description` |
| `users` | Individual accounts | `username` UNIQUE, `employee_id` UNIQUE (assigned by the system, for example `AQR-MGR-002`; never typed or changed), `role_code` FK→roles, `designation_type` (`ZONAL_ADMINISTRATOR`, `SECRETARY`, `DIRECTOR_ADMINISTRATION`, `DIRECTOR_STATE_AUQAF`, `MANAGER`, `STAFF`), `password_hash`, `is_active`, `failed_login_count`, `locked_until`, `must_change_password`, `created_by` FK→users. CHECK: designation must be consistent with role. |
| `sessions` | Server-side sessions | `token_hash` UNIQUE, `user_id` FK, `expires_at`, `last_seen_at`, `ip`, `user_agent`, `revoked_at` |
| `login_attempts` | Rate limiting | `ip`, `username`, `success`, `created_at` (indexed) |
| `password_requests` | "Forgot password" requests shown to the Zonal Administrator | `user_id`, `created_at`, `resolved_at` |
| `password_reset_tokens` | No longer used (kept so no data is dropped) | `token_hash` UNIQUE, `user_id`, `expires_at`, `used_at`, `created_by` |
| `document_categories` | Managed by admin | `name` UNIQUE, `code` UNIQUE, `is_active` |
| `documents` | Document metadata (one per uploaded file) | `document_no` UNIQUE (`AQR-2026-000001`), `submission_ref` (`SUB-2026-000001`, groups a multi-file submission), `title`, `description`, `category_id` FK, `reference_no`, `document_date`, `department`, `office_location`, `remarks`, `uploader_id` FK, `status` enum, `current_version_id`, `signed_version_id`, `director_visible`, `deleted_at`, `deleted_by`, `delete_reason`, `rejection_remarks`, timestamps. Indexes on status, uploader, category, created_at, document_no, reference_no. |
| `document_versions` | Every file ever stored for a document | `document_id` FK, `version_no` (UNIQUE with document), `storage_key` UNIQUE, `original_filename`, `extension`, `mime_type`, `size_bytes`, `sha256`, `scan_status` (`CLEAN`,`NOT_SCANNED`), `uploaded_by` FK, `replace_reason` |
| `approval_records` | Approve / reject / review events | `document_id`, `action` (`UNDER_REVIEW`,`APPROVED`,`REJECTED`), `remarks`, `actor_id`, `version_id`, `created_at` |
| `signing_records` | "Signed by Zonal Administrator" events | `event_id` UNIQUE (`SIG-2026-000001`), `document_id`, `version_id`, `signer_id`, `signer_name`, `signer_designation`, `remarks`, `signed_at`, `revoked_at`, `revoked_reason` |
| `upload_history` | Per-user upload ledger (the only thing Uploaders see) | `user_id`, `document_id`, `submission_ref`, `original_filename`, `size_bytes`, `created_at` |
| `document_audit_logs` | Append-only document trail | `action` (UPLOAD, VIEW, DOWNLOAD, EDIT_METADATA, REPLACE_FILE, APPROVE, SIGN, REJECT, DELETE, RESTORE, ARCHIVE, …), `document_id`, `actor_id`, `details` JSONB, `ip`, `user_agent`, `created_at` |
| `admin_audit_logs` | Append-only administrative trail | `action` (LOGIN, LOGIN_FAILED, LOGOUT, USER_CREATE, USER_UPDATE, USER_ACTIVATE, USER_DEACTIVATE, PASSWORD_RESET_ISSUED, SETTINGS_UPDATE, CATEGORY_*, EXPORT, ACCESS_DENIED…), `actor_id`, `target_user_id`, `details`, `ip`, `user_agent`, `created_at` |
| `system_settings` | Key/value configuration (JSONB) | `allowed_extensions`, `max_file_size_mb`, `zip_enabled`, `max_files_per_submission`, `session_idle_minutes`, … |
| `counters` | Gap-free yearly numbering | (`kind`, `year`) PK, `value` — incremented atomically with `INSERT … ON CONFLICT DO UPDATE … RETURNING` |

Prisma schema: `prisma/schema.prisma`. RLS policies, privileges and audit triggers: `prisma/sql/security.sql`.

---

## 4. Permission matrix

✅ allowed · ❌ denied (enforced in API **and** database) · ◐ restricted subset

| Capability | Zonal Administrator (`SUPER_ADMIN`) | Directorial Viewer (`DIRECTOR`: Secretary, Director Admin, Director State Auqaf) | Uploader (`UPLOADER`: Managers, Staff) |
|---|:-:|:-:|:-:|
| Log in with individual account | ✅ | ✅ | ✅ |
| Upload documents (single, multiple, mixed formats) | ✅ | ❌ | ✅ |
| View list of all documents (all statuses) | ✅ | ❌ | ❌ |
| View signed documents list | ✅ | ✅ (signed + visible only) | ❌ |
| View own upload history (title, time, ref, status) | ✅ | ❌ | ✅ own only |
| View another user's upload history | ✅ | ❌ | ❌ |
| Open / preview a file | ✅ | ◐ signed only | ❌ |
| Download original file | ✅ | ◐ signed only | ❌ |
| Print | ✅ | ◐ signed only | ❌ |
| View document metadata | ✅ | ◐ signed only | ◐ own: title, ID, ref, time, status, rejection remark |
| View approval/signature status | ✅ | ✅ (signed docs) | ◐ own status only |
| Edit metadata | ✅ | ❌ | ❌ |
| Replace file (new version) | ✅ | ❌ | ❌ |
| Version history | ✅ | ❌ | ❌ |
| Mark Under Review / Approve / Reject | ✅ | ❌ | ❌ |
| Mark as Signed by Zonal Administrator | ✅ | ❌ | ❌ |
| Control Director visibility | ✅ | ❌ | ❌ |
| Soft delete / archive / restore | ✅ | ❌ | ❌ |
| Permanently delete | ❌ (no application function exists) | ❌ | ❌ |
| Search & filter | ✅ all | ◐ signed only | ❌ (own list only) |
| Reports & Excel/PDF export | ✅ | ❌ | ❌ |
| Manage users / roles / reset passwords | ✅ | ❌ | ❌ |
| Change own role | ❌ (cannot demote/deactivate self) | ❌ | ❌ |
| Manage categories & system settings | ✅ | ❌ | ❌ |
| View audit logs | ✅ (read-only) | ❌ | ❌ |
| Edit/delete audit logs | ❌ | ❌ | ❌ |
| Change own password | ✅ | ✅ | ✅ |

---

## 5. Security controls

| Requirement | Implementation |
|---|---|
| RBAC | `src/lib/rbac.ts` permission table + per-route checks + DB RLS |
| Password hashing | bcrypt cost 12; password policy for Zonal Administrator accounts only: ≥ 10 chars, upper, lower, digit, symbol. Other users may have any password (department decision) |
| Sessions | 256-bit random token, only SHA-256 stored; idle timeout (default 30 min) + absolute timeout (8 h); "Keep me signed in" sessions last 30 days with no idle timeout; revoked on logout, password change, deactivation |
| Login rate limiting | Per-IP and per-username sliding window from `login_attempts` |
| Account lockout | 5 consecutive failures ⇒ locked 15 minutes (configurable) |
| CSRF | `SameSite=Strict` cookie + `Origin`/`Host` verification on every non-GET API request |
| Input validation | zod schemas on every API body / query |
| File validation | extension allow-list + magic-byte sniffing + size limits + ClamAV |
| Private storage | R2 bucket with no public access; keys never sent to the browser; no presigned URLs |
| Direct-URL protection | Only `/api/documents/:id/file` serves bytes, after role + status checks; deny events are audited |
| Security headers | CSP, HSTS, X-Frame-Options (SAMEORIGIN for PDF preview), nosniff, Referrer-Policy, Permissions-Policy |
| Audit trail | Two append-only tables; `REVOKE UPDATE, DELETE`; trigger raises on modification |
| Session expiry | Server-side check on each request; client auto-logout prompt |
| Backups | See `docs/DEPLOYMENT.md` (PITR for Postgres, R2 bucket replication/versioning) |

---

## 6. Folder layout

```
prisma/schema.prisma          database schema
prisma/sql/security.sql       RLS policies, grants, audit immutability triggers
prisma/seed.ts                roles, default settings, categories, first Zonal Administrator (from env)
src/middleware.ts             headers + CSRF
src/lib/*                     auth, rbac, storage, scanning, file sniffing, ids, time, i18n, validation
src/server/*                  service layer (documents, users, audit, dashboard, reports)
src/app/api/*                 REST route handlers
src/app/(app)/*               authenticated pages (role-aware sidebar)
src/app/login                 public page (includes "Forgot password?")
scripts/role-tests.ts         end-to-end authorization test suite (Test Cases 1–10)
tests/*.test.ts               unit tests (policy, file sniffing)
```

## 7. Future extensions (designed for)

* **Urdu UI** – add `src/lib/i18n/ur.ts`; layout already switches `dir="rtl"`.
* **OCR** – background worker writes extracted text to a `document_text` table protected by the same RLS policy as `documents`, so search never leaks unsigned content to Directors.
* **Cryptographic signatures** – integrate a PKI/e-sign provider; the `signing_records` row would then store the signature blob and certificate chain.
* **New file formats** – add an entry to `FILE_TYPES` in `src/lib/filetypes.ts` and enable it in Settings; no schema change needed.
