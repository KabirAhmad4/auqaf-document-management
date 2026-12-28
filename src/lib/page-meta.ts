import { headers } from "next/headers";

export async function pageMeta() {
  const h = await headers();
  return {
    ip: (h.get("x-forwarded-for")?.split(",")[0].trim() || h.get("x-real-ip") || "unknown").slice(0, 64),
    userAgent: (h.get("user-agent") ?? "").slice(0, 300),
  };
}
