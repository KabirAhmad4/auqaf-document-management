import { NextResponse } from "next/server";
import { api, badRequest } from "@/lib/http";
import { requireApiUser } from "@/lib/auth";
import { withSystem } from "@/lib/prisma";
import { randomToken, sha256 } from "@/lib/password";
import { DRIVE_SCOPES, googleConfigured, redirectUri } from "@/lib/gdrive";

/** Zonal Administrator starts the Google consent flow (signs in on Google's own page). */
export const GET = api(async () => {
  const user = await requireApiUser("settings.manage");
  if (!googleConfigured()) throw badRequest("GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are not configured on the server");
  const state = randomToken();
  // The callback arrives as a cross-site navigation (no SameSite=Strict cookie), so the state is bound to the admin server-side.
  await withSystem((tx) =>
    tx.integrationSecret.create({ data: { key: `oauth_state:${sha256(state)}`, value: JSON.stringify({ userId: user.id, name: user.fullName, exp: Date.now() + 10 * 60_000 }) } }),
  );
  const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  u.search = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!, redirect_uri: redirectUri(), response_type: "code", scope: DRIVE_SCOPES,
    access_type: "offline", prompt: "consent", include_granted_scopes: "true", state,
  }).toString();
  return NextResponse.redirect(u.toString());
});
