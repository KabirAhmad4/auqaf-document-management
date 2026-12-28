import { withSystem } from "@/lib/prisma";
import { sha256 } from "@/lib/password";
import { logAdmin } from "@/lib/audit";
import { clientMeta } from "@/lib/http";
import { redirectUri, saveConnection } from "@/lib/gdrive";

function page(msg: string, ok: boolean) {
  // Same-site follow-up navigation so the session cookie is sent again.
  const target = ok ? "/settings?drive=connected" : `/settings?drive=error&msg=${encodeURIComponent(msg)}`;
  return new Response(
    `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${target}"><p>${ok ? "Google Drive connected." : "Could not connect Google Drive."} <a href="${target}">Continue</a></p>`,
    { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
  );
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const state = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code");
  if (url.searchParams.get("error")) return page(url.searchParams.get("error")!, false);
  const st = await withSystem(async (tx) => {
    const row = await tx.integrationSecret.findUnique({ where: { key: `oauth_state:${sha256(state)}` } });
    if (row) await tx.integrationSecret.delete({ where: { key: row.key } });
    // prune expired states
    return row ? (JSON.parse(row.value) as { userId: string; name: string; exp: number }) : null;
  });
  if (!st || st.exp < Date.now() || !code) return page("invalid or expired request", false);

  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, redirect_uri: redirectUri(), grant_type: "authorization_code" }),
  });
  const tok = await r.json();
  if (!r.ok || !tok.refresh_token) return page(tok.error_description ?? "no refresh token returned", false);
  // Google lets the person untick individual permissions on the consent page.
  if (!String(tok.scope ?? "").split(" ").includes("https://www.googleapis.com/auth/drive.file"))
    return page("the Google Drive permission was not ticked; please try again and allow it", false);
  let email = "";
  try { email = JSON.parse(Buffer.from(String(tok.id_token).split(".")[1], "base64url").toString()).email ?? ""; } catch { /* optional */ }
  await saveConnection({ refreshToken: tok.refresh_token, email, connectedAt: new Date().toISOString(), connectedBy: st.name });
  await withSystem((tx) => logAdmin(tx, "SETTINGS_UPDATE", { id: st.userId, fullName: st.name }, null, { googleDrive: "connected", email }, clientMeta(req)));
  return page("ok", true);
}
