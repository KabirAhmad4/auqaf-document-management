import { withRls, withSystem } from "@/lib/prisma";
import { rlsCtx, type SessionUser } from "@/lib/auth";
import { badRequest, forbidden, notFound } from "@/lib/http";
import { can } from "@/lib/rbac";
import { getSettings, effectiveExtensions } from "@/lib/settings";
import { extensionOf, safeFilename } from "@/lib/filetypes";
import type { IncomingFile } from "./documents";

/** Chunk size must stay under Vercel's ~4.5 MB request limit. */
export const CHUNK_BYTES = 3 * 1024 * 1024;

export async function startStage(user: SessionUser, filename: string, size: number) {
  if (!can(user.role, "document.upload") && !can(user.role, "document.replace")) throw forbidden();
  const name = safeFilename(filename);
  return withRls(rlsCtx(user), async (tx) => {
    const s = await getSettings(tx);
    const ext = extensionOf(name);
    if (!effectiveExtensions(s).includes(ext)) throw badRequest(`"${name}": file type .${ext || "?"} is not permitted`);
    if (size <= 0 || size > s.maxFileSizeMb * 1048576) throw badRequest(`"${name}" exceeds the maximum size of ${s.maxFileSizeMb} MB`);
    // housekeeping: abandoned stages older than 24h
    await tx.uploadStage.deleteMany({ where: { userId: user.id, createdAt: { lt: new Date(Date.now() - 86400_000) } } });
    const st = await tx.uploadStage.create({ data: { userId: user.id, filename: name, sizeBytes: size, totalChunks: Math.ceil(size / CHUNK_BYTES) }, select: { id: true, totalChunks: true } });
    return { stageId: st.id, chunkBytes: CHUNK_BYTES, totalChunks: st.totalChunks };
  });
}

export async function putChunk(user: SessionUser, stageId: string, index: number, data: Buffer) {
  if (data.length === 0 || data.length > CHUNK_BYTES) throw badRequest("Invalid chunk size");
  await withRls(rlsCtx(user), async (tx) => {
    const st = await tx.uploadStage.findFirst({ where: { id: stageId, userId: user.id } });
    if (!st) throw notFound("Upload not found");
    if (!Number.isInteger(index) || index < 0 || index >= st.totalChunks) throw badRequest("Invalid chunk index");
    await tx.uploadChunk.deleteMany({ where: { stageId, index } });
    await tx.uploadChunk.createMany({ data: [{ stageId, index, data: new Uint8Array(data) }] });
  });
  return { ok: true };
}

/** Assembles staged files owned by the user, then deletes the staging rows. */
export async function takeStaged(user: SessionUser, stageIds: string[]): Promise<IncomingFile[]> {
  const files: IncomingFile[] = [];
  for (const id of stageIds) {
    const f = await withRls(rlsCtx(user), async (tx) => {
      const st = await tx.uploadStage.findFirst({ where: { id, userId: user.id }, include: { chunks: { orderBy: { index: "asc" } } } });
      if (!st) throw notFound("Upload not found or expired — please attach the file again");
      if (st.chunks.length !== st.totalChunks || st.chunks.some((c, i) => c.index !== i)) throw badRequest(`"${st.filename}" did not finish uploading`);
      const buf = Buffer.concat(st.chunks.map((c) => Buffer.from(c.data)));
      if (buf.length !== st.sizeBytes) throw badRequest(`"${st.filename}" is incomplete`);
      return { name: st.filename, buf, id: st.id };
    });
    files.push({ name: f.name, buf: f.buf });
  }
  return files;
}

export async function clearStaged(stageIds: string[]) {
  await withSystem((tx) => tx.uploadStage.deleteMany({ where: { id: { in: stageIds } } }));
}
