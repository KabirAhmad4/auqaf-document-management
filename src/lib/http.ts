import { NextResponse } from "next/server";
import { ZodError } from "zod";

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

export const unauthorized = () => new ApiError(401, "Authentication required", "UNAUTHENTICATED");
export const forbidden = (msg = "Access denied") => new ApiError(403, msg, "FORBIDDEN");
export const notFound = (msg = "Not found") => new ApiError(404, msg, "NOT_FOUND");
export const badRequest = (msg: string) => new ApiError(400, msg, "BAD_REQUEST");

type Handler<C> = (req: Request, ctx: C) => Promise<Response>;

/** Wraps a route handler: consistent JSON errors, no stack traces leaked. */
export function api<C>(fn: Handler<C>): Handler<C> {
  return async (req, ctx) => {
    try {
      return await fn(req, ctx);
    } catch (e) {
      if (e instanceof ApiError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
      if (e instanceof ZodError)
        return NextResponse.json({ error: e.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; "), code: "VALIDATION" }, { status: 400 });
      console.error("[api] unhandled error", e);
      return NextResponse.json({ error: "Internal server error" }, { status: 500 });
    }
  };
}

export function json(data: unknown, init?: ResponseInit) {
  return new NextResponse(JSON.stringify(data, (_k, v) => (typeof v === "bigint" ? Number(v) : v)), {
    ...init,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...(init?.headers ?? {}) },
  });
}

export function clientMeta(req: Request) {
  const xff = req.headers.get("x-forwarded-for");
  return {
    ip: (xff?.split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown").slice(0, 64),
    userAgent: (req.headers.get("user-agent") ?? "").slice(0, 300),
  };
}
