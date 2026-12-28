import { api, clientMeta } from "@/lib/http";
import { requireApiUser } from "@/lib/auth";
import { getFile } from "@/server/documents";

export const runtime = "nodejs";
export const maxDuration = 60;
type Ctx = { params: Promise<{ id: string }> };

/** Streamed, because Vercel caps buffered responses at ~4.5 MB. */
function streamOf(buf: Buffer, size = 256 * 1024) {
  let pos = 0;
  return new ReadableStream<Uint8Array>({
    pull(c) {
      if (pos >= buf.length) return c.close();
      c.enqueue(new Uint8Array(buf.subarray(pos, pos + size)));
      pos += size;
    },
  });
}

/**
 * The single gateway for document bytes. Authorises role + document status
 * on every request; nothing is cached; deny events are audited.
 */
export const GET = api<Ctx>(async (req, { params }) => {
  const user = await requireApiUser();
  const url = new URL(req.url);
  const mode = url.searchParams.get("mode") === "inline" ? "inline" : "attachment";
  const f = await getFile(user, (await params).id, url.searchParams.get("version"), mode, clientMeta(req));
  const ascii = f.filename.replace(/[^\x20-\x7E]/g, "_").replace(/"/g, "");
  return new Response(streamOf(f.body), {
    headers: {
      "Content-Type": f.inline ? f.mime : f.previewKind === "text" ? "text/plain; charset=utf-8" : f.mime,
      "Content-Disposition": `${f.inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(f.filename)}`,
      "Content-Length": String(f.body.length),
      "Cache-Control": "no-store, private, max-age=0",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
