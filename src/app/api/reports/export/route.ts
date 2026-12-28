import { api, clientMeta } from "@/lib/http";
import { requireApiUser } from "@/lib/auth";
import { exportExcel, exportPdf } from "@/server/reports";
import { parseQuery } from "@/server/schemas";
import { karachiDayStart } from "@/lib/time";

export const runtime = "nodejs";
export const maxDuration = 60;

export const GET = api(async (req) => {
  const user = await requireApiUser("reports.view");
  const sp = new URL(req.url).searchParams;
  const q = parseQuery(sp);
  const stamp = new Date(karachiDayStart().getTime() + 5 * 3600_000).toISOString().slice(0, 10);
  if (sp.get("format") === "pdf") {
    const buf = await exportPdf(user, q, clientMeta(req));
    return new Response(new Uint8Array(buf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="document-register-${stamp}.pdf"`, "Cache-Control": "no-store" } });
  }
  const buf = await exportExcel(user, q, clientMeta(req));
  return new Response(new Uint8Array(buf), {
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="document-register-${stamp}.xlsx"`, "Cache-Control": "no-store" },
  });
});
