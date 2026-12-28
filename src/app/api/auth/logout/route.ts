import { NextResponse } from "next/server";
import { api, clientMeta } from "@/lib/http";
import { getSessionUser, revokeSession, SESSION_COOKIE, actorOf } from "@/lib/auth";
import { withSystem } from "@/lib/prisma";
import { logAdmin } from "@/lib/audit";

export const POST = api(async (req) => {
  const u = await getSessionUser();
  if (u) {
    await revokeSession(u.sessionId);
    await withSystem((tx) => logAdmin(tx, "LOGOUT", actorOf(u), u.id, undefined, clientMeta(req)));
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, "", { path: "/", expires: new Date(0), httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production" });
  return res;
});
