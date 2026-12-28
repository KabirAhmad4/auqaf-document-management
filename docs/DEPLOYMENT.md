# Deployment Guide — Auqaf Rawalpindi DMS

## 1. Requirements
* Node.js 20 or 22 LTS
* PostgreSQL 15 or newer, either managed or on a server the department controls
* A Cloudflare R2 bucket, or another S3-compatible bucket the department has approved
* ClamAV `clamd`, reachable over TCP (it can run on the same host)
* HTTPS in front of the app: a reverse proxy (Nginx/Caddy) or a platform that terminates TLS

## 2. PostgreSQL roles
Create two roles. The application **must not** connect as the owner, or row-level security can be bypassed.

```sql
CREATE ROLE auqaf_owner LOGIN PASSWORD '<strong-owner-password>';
CREATE ROLE auqaf_app   LOGIN PASSWORD '<strong-app-password>' NOSUPERUSER NOBYPASSRLS;
CREATE DATABASE auqaf_dms OWNER auqaf_owner;
```

## 3. Cloudflare R2
1. Cloudflare dashboard → R2 → **Create bucket** (for example `auqaf-dms-documents`). Leave **Public access disabled**, and don't attach a custom domain.
2. R2 → **Manage API tokens** → create a token with *Object Read & Write* scoped to that bucket only.
3. Put the Account ID, Access Key ID and Secret Access Key in the environment (below).
4. Recommended: turn on **bucket lock / object versioning**, or replicate to a second bucket for disaster recovery.

R2 encrypts data at rest by default. All traffic uses HTTPS. The app never creates public or presigned URLs: every file streams through `/api/documents/:id/file` after an authorization check.

*Other providers:* set `S3_ENDPOINT` (for example `https://storage.googleapis.com` with GCS HMAC keys, or a MinIO URL) and `S3_REGION`.

## 4. ClamAV
```bash
docker run -d --name clamav -p 127.0.0.1:3310:3310 clamav/clamav:stable
```
Set `CLAMAV_HOST=127.0.0.1` and `MALWARE_SCAN_REQUIRED=true`. While the scanner is unreachable, uploads are refused, so unscanned files never get in.

## 5. Environment
Copy `.env.example` to `.env` and fill in every value. Secrets belong only in the environment or the hosting platform's secret store. Never commit them.

| Variable | Notes |
|---|---|
| `DATABASE_URL` | the `auqaf_app` connection (runtime) |
| `DATABASE_ADMIN_URL` | the `auqaf_owner` connection (setup only) |
| `STORAGE_DRIVER` | `r2` in production (`local` is refused in production) |
| `R2_*` | from step 3 |
| `CLAMAV_HOST/PORT`, `MALWARE_SCAN_REQUIRED=true` | from step 4 |
| `APP_URL` | the public HTTPS URL; used for the CSRF origin check, Google redirect and login messages |
| `SEED_ADMIN_*` | the first Zonal Administrator; used once. Remove `SEED_ADMIN_PASSWORD` after seeding |

## 6. Install, set up the database, build, run
```bash
npm ci
npm run db:setup      # creates tables, applies RLS/grants/audit triggers, seeds roles, categories and the first admin
npm run build
npm start             # port 3000; run under systemd/pm2 behind the HTTPS proxy
```
The first administrator must change the password at first login, then creates every other account from **User Management**.

To deploy schema changes later, run `npx prisma db push` followed by `npm run db:security`. For change control, switch to `prisma migrate`.

## 7. Verify
Against a **staging** copy (never production, because the suite creates test accounts):
```bash
BASE_URL=https://staging.example ROLE_TEST_ADMIN_USERNAME=... ROLE_TEST_ADMIN_PASSWORD=... DATABASE_URL=... npm run test:roles
```
It covers acceptance Test Cases 1–10 plus CSRF, lockout, file-content checks and database-level RLS. Expected result: `0 failed`.

## 8. Backups and recovery
* **PostgreSQL:** enable point-in-time recovery (WAL archiving) or managed backups. Also take a daily `pg_dump`, encrypt it and store it off-site. Test a restore every quarter.
* **R2:** keep object versioning/lock on, and replicate nightly to a second bucket in another account (for example with `rclone sync`). Objects are never overwritten or deleted by the app: each file version has its own key.
* Back up the database and the bucket together. Metadata and files are linked by `storage_key`.
* Deletion in the app is a soft delete. No application function permanently deletes documents, versions or audit logs.

## 9. Hardening checklist
- [ ] HTTPS only; HSTS is sent automatically in production
- [ ] Database not reachable from the internet; app role is not SUPERUSER or BYPASSRLS (the setup script checks this)
- [ ] R2 bucket private; API token scoped to that one bucket
- [ ] `MALWARE_SCAN_REQUIRED=true` and ClamAV signatures updating (`freshclam`)
- [ ] `SEED_ADMIN_PASSWORD` removed after the first run
- [ ] Reverse proxy upload limit (for example Nginx `client_max_body_size`) set at or above the maximum file size × files per submission
- [ ] Server clock synced (NTP). Times are stored in UTC and shown in Asia/Karachi
