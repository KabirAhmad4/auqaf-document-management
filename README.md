<p align="center"><img src="public/auqaf-logo.png" alt="Auqaf logo" width="110"></p>

<h1 align="center">Auqaf Rawalpindi – Digital Document Management System</h1>

A secure web app for the Auqaf & Religious Affairs Department, Rawalpindi Zone. Staff submit documents from a phone or computer, the Zonal Administrator reviews and signs them off, and the Secretary and Directors see only what has been signed.

| Administrator dashboard | Upload form | Signed document |
|---|---|---|
| ![Dashboard](docs/screenshots/dashboard.png) | ![Upload](docs/screenshots/upload.png) | ![Signed](docs/screenshots/signed.png) |

*The screenshots use sample data.*

## Who can do what

| Group | Who | Access |
|---|---|---|
| Zonal Administrator | Zonal Administrator | Everything: review, approve, sign, users, logs, reports, settings |
| Directorial Viewer | Secretary, Director Administration, Director State Auqaf | Only documents signed by the Zonal Administrator |
| Uploader | Managers, Staff | Upload files and see their own submission history. They cannot open or download files, even their own |

These rules are enforced twice: in the API and by PostgreSQL row-level security.

## Features

- **Approval workflow:** pending, under review, approved, signed, rejected with a reason, archived.
- **Versions:** replacing a signed file sends the document back for signing again.
- **User accounts:** Employee IDs are assigned automatically by user type. The administrator can copy ready-to-send login details.
- **Forgotten passwords:** a request appears on the administrator's dashboard, who sets a new password.
- **Phones:** installable as an app, large files upload in small parts, and people can stay signed in for 30 days.
- **Audit logs:** the app cannot edit or delete log entries.
- **Search, dashboards and reports:** exports to Excel and PDF.
- **English and Urdu:** the main screens can be switched to Urdu; some pages are still English only.

"Mark as Signed" records who approved a document and when. It is **not** a cryptographic digital signature.

## Built with

Next.js 15, React 19, TypeScript, Prisma 6, PostgreSQL. Files go to Google Drive by default, or to Cloudflare R2 or another S3-compatible store.

## Run it on your computer

You need Node.js 20 or 22 and PostgreSQL 15 or newer. Create the two database roles first, as described in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#2-postgresql-roles).

```bash
cp .env.example .env     # fill in the values
npm install
npm run db:setup         # tables, security policies, first administrator
npm run dev              # http://localhost:3000
```

With `STORAGE_DRIVER=local`, files are kept in a local folder. Without a ClamAV virus scanner, set `MALWARE_SCAN_REQUIRED=false` for local use.

## Deploy to Vercel and Neon

1. Create a Neon PostgreSQL project and a Vercel project.
2. Run `node scripts/make-vercel-env.mjs` to create the settings file, then add those values to Vercel. Never commit that file.
3. Deploy. The production build creates the tables, applies the security policies and adds the first administrator.
4. Create a Google OAuth web client with the redirect address `https://<your-site>/api/google/callback`. Add `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in Vercel, redeploy, then use **Settings → Connect Google Drive**.

For a server you manage yourself, see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Tests

```bash
npm run typecheck
npm run test:roles       # needs a running server and a TEST database, never the live one
```

The role suite has 238 checks covering permissions, database policies, uploads, sign-in and automatic IDs. There are no unit tests yet.

## Known limits

- There is no virus scanning on Vercel. Run the app with ClamAV on your own server if you need it.
- Only administrator accounts must have a strong password. Other accounts can use any password, so choose ones that are hard to guess.

## User guides (Urdu)

| For | PDF | Video |
|---|---|---|
| Managers and staff | [PDF](guides/1-Uploader-Guide-Urdu.pdf) | [Video](guides/1-Uploader-Guide-Urdu.mp4) |
| Zonal Administrator | [PDF](guides/2-Zonal-Administrator-Guide-Urdu.pdf) | [Video](guides/2-Zonal-Administrator-Guide-Urdu.mp4) |
| Secretary and Directors | [PDF](guides/3-Secretary-Directors-Guide-Urdu.pdf) | [Video](guides/3-Secretary-Directors-Guide-Urdu.mp4) |

## More

[Architecture and permission matrix](docs/ARCHITECTURE.md) · [Deployment guide](docs/DEPLOYMENT.md)

## Licence

All rights reserved. No open-source licence has been granted. The department's name and logo belong to the department.
