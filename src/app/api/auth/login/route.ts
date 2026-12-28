import { z } from "zod";
import { NextResponse } from "next/server";
import { api, clientMeta } from "@/lib/http";
import { login, SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth";

const schema = z.object({ username: z.string().min(1).max(60), password: z.string().min(1).max(200), remember: z.boolean().default(false) });

export const POST = api(async (req) => {
  const body = schema.parse(await req.json());
  const { token, expiresAt, user } = await login(body.username, body.password, body.remember, clientMeta(req));
  const res = NextResponse.json({ ok: true, mustChangePassword: user.mustChangePassword, role: user.role });
  res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(expiresAt));
  return res;
});
