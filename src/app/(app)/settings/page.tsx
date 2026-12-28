import { requirePageUser, rlsCtx } from "@/lib/auth";
import { withRls } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { FILE_TYPES } from "@/lib/filetypes";
import { scanRequired } from "@/lib/scan";
import { getConnection, googleConfigured, redirectUri } from "@/lib/gdrive";
import { fmtDateTime } from "@/lib/time";
import { SettingsClient } from "@/components/SimpleAdminClients";
import { DriveCard } from "@/components/DriveCard";

export const dynamic = "force-dynamic";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ drive?: string; msg?: string }> }) {
  const user = await requirePageUser("settings.manage");
  const q = await searchParams;
  const settings = await withRls(rlsCtx(user), (tx) => getSettings(tx));
  const fileTypes = Object.values(FILE_TYPES).map((f) => ({ ext: f.ext, label: f.label }));
  const driver = process.env.STORAGE_DRIVER ?? "gdrive";

  let conn: Awaited<ReturnType<typeof getConnection>> = null;
  let loadError: string | null = null;
  try { conn = await getConnection(); } catch { loadError = "The saved Google Drive connection could not be read (was APP_SECRET changed?). Please connect again."; }
  const notice =
    q.drive === "connected" ? { type: "success" as const, text: "Google Drive connected." }
    : q.drive === "error" ? { type: "error" as const, text: `Could not connect Google Drive: ${String(q.msg ?? "unknown error").slice(0, 200)}` }
    : null;

  return (
    <>
      <div className="page-head"><div><h1>System Settings</h1><div className="muted">Changes take effect immediately and are recorded in the administrative audit log.</div></div></div>
      <div className="alert info small">
        Storage driver: <strong>{driver}</strong> · Malware scanner: <strong>{process.env.CLAMAV_HOST ? `${process.env.CLAMAV_HOST}:${process.env.CLAMAV_PORT ?? 3310}` : "not configured"}</strong> · Scan required: <strong>{scanRequired() ? "yes" : "no"}</strong> · Timezone: <strong>Asia/Karachi</strong>
      </div>
      <DriveCard
        active={driver === "gdrive"} configured={googleConfigured()} redirectUri={redirectUri()} loadError={loadError} notice={notice}
        connection={conn ? { email: conn.email, connectedBy: conn.connectedBy, connectedAt: fmtDateTime(new Date(conn.connectedAt)) } : null}
      />
      <SettingsClient settings={settings} fileTypes={fileTypes} />
    </>
  );
}
