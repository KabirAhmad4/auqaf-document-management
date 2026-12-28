import { NextResponse, type NextRequest } from "next/server";
import { appUrl } from "@/lib/app-url";

/**
 * - CSRF: every state-changing /api request must come from our own origin.
 *   (Session cookie is also SameSite=Strict.)
 * - Security headers on every response.
 */
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const method = req.method.toUpperCase();

  if (pathname.startsWith("/api/") && !["GET", "HEAD", "OPTIONS"].includes(method)) {
    const origin = req.headers.get("origin");
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    const allowed = new Set<string>();
    if (appUrl()) allowed.add(new URL(appUrl()).host);
    if (process.env.VERCEL_URL) allowed.add(process.env.VERCEL_URL); // this deployment's own address
    if (host) allowed.add(host);
    let ok = false;
    try {
      ok = !!origin && allowed.has(new URL(origin).host);
    } catch {
      ok = false;
    }
    if (!ok) return NextResponse.json({ error: "Cross-site request blocked" }, { status: 403 });
  }

  const res = NextResponse.next();
  const isDev = process.env.NODE_ENV !== "production";
  res.headers.set(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      "connect-src 'self'",
      "frame-src 'self' blob:",
      "object-src 'self'",
      "frame-ancestors 'self'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; "),
  );
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("X-Frame-Options", "SAMEORIGIN");
  res.headers.set("Referrer-Policy", "no-referrer");
  res.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  if (!isDev) res.headers.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains");
  return res;
}

export const config = { matcher: ["/((?!_next/static|_next/image).*)"] };
