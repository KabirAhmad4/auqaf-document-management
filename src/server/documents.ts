import { randomUUID, createHash } from "node:crypto";
import { Prisma, type DocumentStatus } from "@prisma/client";
import { withRls, type Tx } from "@/lib/prisma";
import { actorOf, rlsCtx, type SessionUser } from "@/lib/auth";
import { logDoc, type Meta } from "@/lib/audit";
import { ApiError, badRequest, forbidden, notFound } from "@/lib/http";
import { can } from "@/lib/rbac";
import { nextId } from "@/lib/ids";
import { getSettings, effectiveExtensions } from "@/lib/settings";
import { FILE_TYPES, contentMatches, extensionOf, safeFilename } from "@/lib/filetypes";
import { storage } from "@/lib/storage";
import { scanBuffer, scanRequired } from "@/lib/scan";
import { karachiYear, parseKarachiDate } from "@/lib/time";

// ---------------------------------------------------------------------------
// Upload
// ---------------------------------------------------------------------------

export type UploadFields = {
  title: string;
  description: string;
  categoryId?: string | null;
  referenceNo?: string | null;
  documentDate?: string | null;
  department?: string | null;
  officeLocation?: string | null;
  remarks?: string | null;
};

type PreparedFile = { name: string; ext: string; mime: string; buf: Buffer; sha256: string; scanned: boolean };

export type IncomingFile = { name: string; buf: Buffer };

async function prepareFile(file: IncomingFile, allowed: string[], maxBytes: number, user: SessionUser, meta: Meta): Promise<PreparedFile> {
  const name = safeFilename(file.name);
  const ext = extensionOf(name);
  if (!ext || !allowed.includes(ext) || !FILE_TYPES[ext]) throw badRequest(`"${name}": file type .${ext || "?"} is not permitted`);
  if (file.buf.length === 0) throw badRequest(`"${name}" is empty`);
  if (file.buf.length > maxBytes) throw badRequest(`"${name}" exceeds the maximum size of ${Math.round(maxBytes / 1048576)} MB`);
  const buf = file.buf;
  if (!contentMatches(buf, ext)) throw badRequest(`"${name}": file content does not match the .${ext} format`);
  const sha256 = createHash("sha256").update(buf).digest("hex");

  const scan = await scanBuffer(buf);
  if (scan.status === "INFECTED") {
    await withRls(rlsCtx(user), (tx) => logDoc(tx, "UPLOAD_REJECTED_MALWARE", actorOf(user), null, { filename: name, signature: scan.signature, sha256 }, meta));
    throw badRequest(`"${name}" was rejected: malware detected (${scan.signature})`);
  }
  if (scan.status === "UNAVAILABLE" && scanRequired()) {
    console.error("[scan] unavailable:", scan.reason);
    throw new ApiError(503, "The malware scanner is unavailable, so uploads are temporarily disabled. Please try again later.");
  }
  return { name, ext, mime: FILE_TYPES[ext].mime, buf, sha256, scanned: scan.status === "CLEAN" };
}

function cleanOpt(v: string | null | undefined) {
  const t = v?.trim();
  return t ? t : null;
}

export async function uploadDocuments(user: SessionUser, meta: Meta, fields: UploadFields, files: IncomingFile[]) {
  if (!can(user.role, "document.upload")) throw forbidden();
  const settings = await withRls(rlsCtx(user), (tx) => getSettings(tx));
  if (files.length === 0) throw badRequest("Please attach at least one file");
  if (files.length > settings.maxFilesPerSubmission) throw badRequest(`At most ${settings.maxFilesPerSubmission} files per submission`);

  const allowed = effectiveExtensions(settings);
  const maxBytes = settings.maxFileSizeMb * 1048576;
  // Validate & scan ALL files first: a submission is accepted whole or not at all.
  const prepared: PreparedFile[] = [];
  for (const f of files) prepared.push(await prepareFile(f, allowed, maxBytes, user, meta));

  const year = karachiYear();
  const planned = prepared.map((p) => ({ ...p, docId: randomUUID(), versionId: randomUUID(), key: "" }));
  for (const p of planned) {
    // Opaque storage path; original filename lives only in metadata.
    p.key = await storage().put(`${year}/${p.docId}/${p.versionId}.${p.ext}`, p.buf, p.mime, p.sha256);
  }

  return withRls(rlsCtx(user), async (tx) => {
    if (fields.categoryId) {
      const cat = await tx.documentCategory.findFirst({ where: { id: fields.categoryId, isActive: true }, select: { id: true } });
      if (!cat) throw badRequest("Invalid category");
    }
    const submissionRef = await nextId(tx, "SUB");
    const results: { documentNo: string; title: string; filename: string }[] = [];
    for (const p of planned) {
      const documentNo = await nextId(tx, "DOC");
      const title = planned.length > 1 ? `${fields.title.trim()} (${p.name})` : fields.title.trim();
      await tx.document.create({
        data: {
          id: p.docId, documentNo, submissionRef, title, description: fields.description.trim(),
          categoryId: fields.categoryId || null, referenceNo: cleanOpt(fields.referenceNo),
          documentDate: fields.documentDate ? new Date(fields.documentDate + "T00:00:00Z") : null,
          department: cleanOpt(fields.department), officeLocation: cleanOpt(fields.officeLocation), remarks: cleanOpt(fields.remarks),
          uploaderId: user.id, status: "PENDING_REVIEW", currentVersionId: p.versionId,
        },
        select: { id: true },
      });
      // createMany = INSERT without RETURNING: uploaders have insert-only access to versions.
      await tx.documentVersion.createMany({
        data: [{
          id: p.versionId, documentId: p.docId, versionNo: 1, storageKey: p.key,
          originalFilename: p.name, extension: p.ext, mimeType: p.mime, sizeBytes: BigInt(p.buf.length), sha256: p.sha256,
          scanStatus: p.scanned ? "CLEAN" : "NOT_SCANNED", uploadedById: user.id,
        }],
      });
      await tx.uploadHistory.createMany({
        data: [{ userId: user.id, documentId: p.docId, submissionRef, originalFilename: p.name, sizeBytes: BigInt(p.buf.length) }],
      });
      await logDoc(tx, "UPLOAD", actorOf(user), p.docId, { documentNo, submissionRef, filename: p.name, size: p.buf.length, sha256: p.sha256, scanned: p.scanned }, meta);
      results.push({ documentNo, title, filename: p.name });
    }
    return { submissionRef, documents: results, status: "PENDING_REVIEW" as const };
  });
}

// ---------------------------------------------------------------------------
// Listing & search (Zonal Administrator: all; Director: signed only)
// ---------------------------------------------------------------------------

export type DocQuery = {
  q?: string; status?: DocumentStatus | "DELETED"; categoryId?: string; uploaderId?: string;
  from?: string; to?: string; month?: string; year?: string;
  sort?: "createdAt" | "title" | "documentNo" | "signedAt"; dir?: "asc" | "desc"; page?: number; pageSize?: number;
};

export function buildWhere(user: SessionUser, q: DocQuery): Prisma.DocumentWhereInput {
  const and: Prisma.DocumentWhereInput[] = [];
  if (user.role === "SUPER_ADMIN") {
    if (q.status === "DELETED") and.push({ deletedAt: { not: null } });
    else {
      and.push({ deletedAt: null });
      if (q.status) and.push({ status: q.status });
    }
  } else if (user.role === "DIRECTOR") {
    // Never relaxable by query parameters. RLS enforces the same condition.
    and.push({ status: "SIGNED", deletedAt: null, directorVisible: true, signedVersionId: { not: null } });
  } else {
    throw forbidden();
  }
  if (q.q?.trim()) {
    const s = q.q.trim().slice(0, 200);
    and.push({
      OR: [
        { title: { contains: s, mode: "insensitive" } },
        { description: { contains: s, mode: "insensitive" } },
        { documentNo: { contains: s, mode: "insensitive" } },
        { referenceNo: { contains: s, mode: "insensitive" } },
        { submissionRef: { contains: s, mode: "insensitive" } },
        { uploader: { fullName: { contains: s, mode: "insensitive" } } },
      ],
    });
  }
  if (q.categoryId) and.push({ categoryId: q.categoryId });
  if (q.uploaderId) and.push({ uploaderId: q.uploaderId });
  const range: { gte?: Date; lt?: Date } = {};
  if (q.from && /^\d{4}-\d{2}-\d{2}$/.test(q.from)) range.gte = parseKarachiDate(q.from);
  if (q.to && /^\d{4}-\d{2}-\d{2}$/.test(q.to)) range.lt = new Date(parseKarachiDate(q.to).getTime() + 86400_000);
  if (q.month && /^\d{4}-\d{2}$/.test(q.month)) {
    const [y, m] = q.month.split("-").map(Number);
    range.gte = parseKarachiDate(`${y}-${String(m).padStart(2, "0")}-01`);
    range.lt = parseKarachiDate(m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`);
  } else if (q.year && /^\d{4}$/.test(q.year)) {
    range.gte = parseKarachiDate(`${q.year}-01-01`);
    range.lt = parseKarachiDate(`${Number(q.year) + 1}-01-01`);
  }
  if (range.gte || range.lt) and.push({ createdAt: range });
  return { AND: and };
}

const listSelect = {
  id: true, documentNo: true, submissionRef: true, title: true, description: true, referenceNo: true, documentDate: true,
  department: true, officeLocation: true, status: true, directorVisible: true, createdAt: true, updatedAt: true, deletedAt: true,
  category: { select: { id: true, name: true } },
  uploader: { select: { id: true, fullName: true, designation: true } },
  signings: { where: { revokedAt: null }, orderBy: { signedAt: "desc" as const }, take: 1, select: { signedAt: true, signerName: true, eventId: true } },
} satisfies Prisma.DocumentSelect;

export async function listDocuments(user: SessionUser, q: DocQuery) {
  if (!can(user.role, "document.listAll") && !can(user.role, "document.listSigned")) throw forbidden();
  const page = Math.max(1, q.page ?? 1);
  const pageSize = Math.min(100, Math.max(5, q.pageSize ?? 20));
  const where = buildWhere(user, q);
  const dir = q.dir === "asc" ? "asc" : "desc";
  const orderBy: Prisma.DocumentOrderByWithRelationInput =
    q.sort === "title" ? { title: dir } : q.sort === "documentNo" ? { documentNo: dir } : { createdAt: dir };
  return withRls(rlsCtx(user), async (tx) => {
    const [total, rows] = await Promise.all([
      tx.document.count({ where }),
      tx.document.findMany({ where, orderBy, skip: (page - 1) * pageSize, take: pageSize, select: listSelect }),
    ]);
    const items = rows.map(({ signings, ...d }) => ({
      ...d,
      signedAt: signings[0]?.signedAt ?? null,
      signerName: signings[0]?.signerName ?? null,
      // Directors only ever see signed docs; don't expose admin-only fields to them
      ...(user.role === "DIRECTOR" ? { directorVisible: undefined, deletedAt: undefined } : {}),
    }));
    return { total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)), items };
  });
}

// ---------------------------------------------------------------------------
// Single document
// ---------------------------------------------------------------------------

export async function getDocument(user: SessionUser, id: string, meta: Meta) {
  if (!can(user.role, "document.viewMetadata")) throw forbidden();
  if (!isUuid(id)) throw notFound("Document not found");
  const result = await getDocumentTx(user, id, meta);
  if (!result) {
    await withRls(rlsCtx(user), (tx) => logDoc(tx, "FILE_ACCESS_DENIED", actorOf(user), null, { attemptedId: id, reason: "not signed or not visible" }, meta));
    throw notFound("Document not found");
  }
  return result;
}

async function getDocumentTx(user: SessionUser, id: string, meta: Meta) {
  return withRls(rlsCtx(user), async (tx) => {
    if (user.role === "DIRECTOR") {
      const d = await tx.document.findFirst({
        where: { id, status: "SIGNED", deletedAt: null, directorVisible: true },
        select: {
          ...listSelect,
          remarks: true, signedVersionId: true,
          signings: { where: { revokedAt: null }, orderBy: { signedAt: "desc" }, take: 1, select: { eventId: true, signerName: true, signerDesignation: true, signedAt: true, remarks: true, versionNo: true } },
        },
      });
      if (!d) return null; // logged and raised outside the transaction so the audit row is committed
      const version = d.signedVersionId
        ? await tx.documentVersion.findUnique({ where: { id: d.signedVersionId }, select: { id: true, originalFilename: true, extension: true, mimeType: true, sizeBytes: true, versionNo: true } })
        : null;
      await logDoc(tx, "VIEW_METADATA", actorOf(user), id, undefined, meta);
      return { role: "DIRECTOR" as const, document: d, version, preview: version ? FILE_TYPES[version.extension]?.preview ?? null : null };
    }
    // Zonal Administrator
    const d = await tx.document.findUnique({
      where: { id },
      include: {
        category: true,
        uploader: { select: { id: true, fullName: true, designation: true, employeeId: true } },
        versions: { orderBy: { versionNo: "desc" }, include: { uploadedBy: { select: { fullName: true } } } },
        approvals: { orderBy: { createdAt: "desc" }, include: { actor: { select: { fullName: true } } } },
        signings: { orderBy: { signedAt: "desc" } },
      },
    });
    if (!d) throw notFound("Document not found");
    const audit = await tx.documentAuditLog.findMany({ where: { documentId: id }, orderBy: { createdAt: "desc" }, take: 200 });
    await logDoc(tx, "VIEW_METADATA", actorOf(user), id, undefined, meta);
    const current = d.versions.find((v) => v.id === d.currentVersionId) ?? d.versions[0];
    return { role: "SUPER_ADMIN" as const, document: d, current, audit, preview: current ? FILE_TYPES[current.extension]?.preview ?? null : null };
  });
}

// ---------------------------------------------------------------------------
// File access — the ONLY path through which document bytes leave the system
// ---------------------------------------------------------------------------

export async function getFile(user: SessionUser, id: string, versionId: string | null, mode: "inline" | "attachment", meta: Meta) {
  const deny = async (reason: string) => {
    await withRls(rlsCtx(user), (tx) => logDoc(tx, "FILE_ACCESS_DENIED", actorOf(user), isUuid(id) ? id : null, { reason, mode, attemptedId: id }, meta));
    return forbidden("You are not authorised to access this file");
  };
  // Uploaders (Managers/Staff) may never open, preview or download files — not even their own.
  if (!can(user.role, mode === "inline" ? "document.preview" : "document.download")) throw await deny("role not permitted");
  if (!isUuid(id) || (versionId && !isUuid(versionId))) throw await deny("invalid id");

  const found = await withRls(rlsCtx(user), async (tx) => {
    let version;
    if (user.role === "DIRECTOR") {
      const d = await tx.document.findFirst({ where: { id, status: "SIGNED", deletedAt: null, directorVisible: true }, select: { signedVersionId: true } });
      if (!d?.signedVersionId) return null;
      if (versionId && versionId !== d.signedVersionId) return null; // only the signed version
      version = await tx.documentVersion.findFirst({ where: { id: d.signedVersionId, documentId: id } });
    } else if (user.role === "SUPER_ADMIN") {
      const d = await tx.document.findUnique({ where: { id }, select: { currentVersionId: true } });
      if (!d) return null;
      version = await tx.documentVersion.findFirst({ where: { id: versionId ?? d.currentVersionId ?? undefined, documentId: id } });
    } else return null;
    if (!version) return null;
    await logDoc(tx, mode === "inline" ? "PREVIEW" : "DOWNLOAD", actorOf(user), id, { versionNo: version.versionNo, filename: version.originalFilename }, meta);
    return version;
  });
  if (!found) throw await deny(user.role === "DIRECTOR" ? "document not signed / not visible" : "not found");

  const def = FILE_TYPES[found.extension];
  const canInline = mode === "inline" && !!def?.preview;
  const body = await storage().get(found.storageKey);
  return { body, filename: found.originalFilename, mime: found.mimeType, inline: canInline, previewKind: def?.preview ?? null };
}

// ---------------------------------------------------------------------------
// Administrator actions
// ---------------------------------------------------------------------------

function requireAdmin(user: SessionUser) {
  if (user.role !== "SUPER_ADMIN") throw forbidden();
}

export type MetadataUpdate = Partial<UploadFields>;

export async function updateMetadata(user: SessionUser, id: string, data: MetadataUpdate, meta: Meta) {
  requireAdmin(user);
  return withRls(rlsCtx(user), async (tx) => {
    const before = await tx.document.findUnique({ where: { id } });
    if (!before || before.deletedAt) throw notFound("Document not found");
    const patch: Prisma.DocumentUpdateInput = {};
    if (data.title !== undefined) patch.title = data.title.trim();
    if (data.description !== undefined) patch.description = data.description.trim();
    if (data.referenceNo !== undefined) patch.referenceNo = cleanOpt(data.referenceNo);
    if (data.department !== undefined) patch.department = cleanOpt(data.department);
    if (data.officeLocation !== undefined) patch.officeLocation = cleanOpt(data.officeLocation);
    if (data.remarks !== undefined) patch.remarks = cleanOpt(data.remarks);
    if (data.documentDate !== undefined) patch.documentDate = data.documentDate ? new Date(data.documentDate + "T00:00:00Z") : null;
    if (data.categoryId !== undefined) patch.category = data.categoryId ? { connect: { id: data.categoryId } } : { disconnect: true };
    await tx.document.update({ where: { id }, data: patch, select: { id: true } });
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    for (const k of Object.keys(data) as (keyof MetadataUpdate)[]) {
      const from = (before as Record<string, unknown>)[k];
      changes[k] = { from: from instanceof Date ? from.toISOString().slice(0, 10) : from ?? null, to: data[k] ?? null };
    }
    await logDoc(tx, "EDIT_METADATA", actorOf(user), id, { changes } as Prisma.InputJsonValue, meta);
    return { ok: true };
  });
}

export async function replaceFile(user: SessionUser, id: string, file: IncomingFile, reason: string, meta: Meta) {
  requireAdmin(user);
  if (!reason.trim()) throw badRequest("A reason for replacing the file is required");
  const settings = await withRls(rlsCtx(user), (tx) => getSettings(tx));
  const p = await prepareFile(file, effectiveExtensions(settings), settings.maxFileSizeMb * 1048576, user, meta);
  const exists = await withRls(rlsCtx(user), (tx) => tx.document.findUnique({ where: { id }, select: { id: true, deletedAt: true, status: true } }));
  if (!exists || exists.deletedAt) throw notFound("Document not found");
  if (exists.status === "ARCHIVED") throw badRequest("Un-archive the document before replacing its file");

  const versionId = randomUUID();
  const key = await storage().put(`${karachiYear()}/${id}/${versionId}.${p.ext}`, p.buf, p.mime, p.sha256);

  return withRls(rlsCtx(user), async (tx) => {
    const d = await tx.document.findUnique({ where: { id }, select: { status: true, versions: { select: { versionNo: true }, orderBy: { versionNo: "desc" }, take: 1 } } });
    if (!d) throw notFound();
    const versionNo = (d.versions[0]?.versionNo ?? 0) + 1;
    await tx.documentVersion.create({
      data: {
        id: versionId, documentId: id, versionNo, storageKey: key, originalFilename: p.name, extension: p.ext, mimeType: p.mime,
        sizeBytes: BigInt(p.buf.length), sha256: p.sha256, scanStatus: p.scanned ? "CLEAN" : "NOT_SCANNED", uploadedById: user.id, replaceReason: reason.trim(),
      },
      select: { id: true },
    });
    const wasSigned = d.status === "SIGNED";
    await tx.document.update({
      where: { id },
      // A signature attests a specific version: replacing the file requires re-signing.
      data: { currentVersionId: versionId, ...(wasSigned ? { status: "APPROVED", signedVersionId: null } : {}) },
      select: { id: true },
    });
    if (wasSigned) {
      await tx.signingRecord.updateMany({ where: { documentId: id, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: `File replaced (v${versionNo}): ${reason.trim()}` } });
    }
    await logDoc(tx, "REPLACE_FILE", actorOf(user), id, { versionNo, filename: p.name, reason: reason.trim(), sha256: p.sha256, signatureRevoked: wasSigned }, meta);
    return { versionNo, signatureRevoked: wasSigned };
  });
}

export type WorkflowAction =
  | { action: "UNDER_REVIEW"; remarks?: string }
  | { action: "APPROVE"; remarks?: string }
  | { action: "REJECT"; remarks: string }
  | { action: "SIGN"; remarks?: string; designation?: string }
  | { action: "REVOKE_SIGNATURE"; remarks: string }
  | { action: "ARCHIVE"; remarks?: string }
  | { action: "UNARCHIVE" }
  | { action: "SET_VISIBILITY"; visible: boolean }
  | { action: "DELETE"; remarks: string }
  | { action: "RESTORE"; remarks?: string };

async function transition(tx: Tx, id: string, from: DocumentStatus[], data: Prisma.DocumentUpdateManyMutationInput, label: string) {
  const r = await tx.document.updateMany({ where: { id, deletedAt: null, status: { in: from } }, data });
  if (r.count !== 1) throw badRequest(`This document cannot be ${label} in its current state`);
}

export async function applyWorkflow(user: SessionUser, id: string, w: WorkflowAction, meta: Meta) {
  requireAdmin(user);
  if (!isUuid(id)) throw notFound();
  return withRls(rlsCtx(user), async (tx) => {
    const d = await tx.document.findUnique({ where: { id }, select: { id: true, status: true, currentVersionId: true, deletedAt: true, archivedFrom: true, signedVersionId: true } });
    if (!d) throw notFound("Document not found");
    const actor = actorOf(user);
    const remarks = "remarks" in w ? w.remarks?.trim() || null : null;

    switch (w.action) {
      case "UNDER_REVIEW":
        await transition(tx, id, ["PENDING_REVIEW"], { status: "UNDER_REVIEW" }, "marked under review");
        await tx.approvalRecord.create({ data: { documentId: id, action: "UNDER_REVIEW", remarks, actorId: user.id, versionId: d.currentVersionId }, select: { id: true } });
        await logDoc(tx, "UNDER_REVIEW", actor, id, { remarks }, meta);
        break;
      case "APPROVE":
        await transition(tx, id, ["PENDING_REVIEW", "UNDER_REVIEW", "REJECTED"], { status: "APPROVED", rejectionRemarks: null }, "approved");
        await tx.approvalRecord.create({ data: { documentId: id, action: "APPROVED", remarks, actorId: user.id, versionId: d.currentVersionId }, select: { id: true } });
        await logDoc(tx, "APPROVE", actor, id, { remarks }, meta);
        break;
      case "REJECT":
        if (!remarks) throw badRequest("Remarks are required when rejecting a document");
        await transition(tx, id, ["PENDING_REVIEW", "UNDER_REVIEW", "APPROVED"], { status: "REJECTED", rejectionRemarks: remarks }, "rejected");
        await tx.approvalRecord.create({ data: { documentId: id, action: "REJECTED", remarks, actorId: user.id, versionId: d.currentVersionId }, select: { id: true } });
        await logDoc(tx, "REJECT", actor, id, { remarks }, meta);
        break;
      case "SIGN": {
        if (!d.currentVersionId) throw badRequest("Document has no file version");
        const version = await tx.documentVersion.findUnique({ where: { id: d.currentVersionId }, select: { versionNo: true } });
        await transition(tx, id, ["APPROVED"], { status: "SIGNED", signedVersionId: d.currentVersionId }, "signed (it must be approved first)");
        const eventId = await nextId(tx, "SIG");
        const signedAt = new Date();
        await tx.signingRecord.create({
          data: {
            eventId, documentId: id, versionId: d.currentVersionId, versionNo: version?.versionNo ?? 1, signerId: user.id,
            signerName: user.fullName, signerDesignation: w.designation?.trim() || user.designation || "Zonal Administrator", remarks, signedAt,
          },
          select: { id: true },
        });
        await logDoc(tx, "SIGN", actor, id, { eventId, versionNo: version?.versionNo, remarks, note: "Authenticated approval event (not a cryptographic digital signature)" }, meta);
        return { ok: true, eventId, signedAt };
      }
      case "REVOKE_SIGNATURE":
        if (!remarks) throw badRequest("Remarks are required when revoking a signature");
        await transition(tx, id, ["SIGNED"], { status: "APPROVED", signedVersionId: null }, "un-signed");
        await tx.signingRecord.updateMany({ where: { documentId: id, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: remarks } });
        await logDoc(tx, "REVOKE_SIGNATURE", actor, id, { remarks }, meta);
        break;
      case "ARCHIVE":
        await transition(tx, id, ["PENDING_REVIEW", "UNDER_REVIEW", "APPROVED", "SIGNED", "REJECTED"], { status: "ARCHIVED", archivedFrom: d.status }, "archived");
        await logDoc(tx, "ARCHIVE", actor, id, { from: d.status, remarks }, meta);
        break;
      case "UNARCHIVE": {
        let back: DocumentStatus = d.archivedFrom ?? "PENDING_REVIEW";
        if (back === "SIGNED" && !d.signedVersionId) back = "APPROVED";
        await transition(tx, id, ["ARCHIVED"], { status: back, archivedFrom: null }, "un-archived");
        await logDoc(tx, "UNARCHIVE", actor, id, { to: back }, meta);
        break;
      }
      case "SET_VISIBILITY": {
        const r = await tx.document.updateMany({ where: { id, deletedAt: null }, data: { directorVisible: w.visible } });
        if (r.count !== 1) throw badRequest("Cannot change visibility");
        await logDoc(tx, "VISIBILITY_CHANGE", actor, id, { directorVisible: w.visible }, meta);
        break;
      }
      case "DELETE": {
        if (!remarks) throw badRequest("A reason is required to delete a document");
        // Soft delete only. Files, versions and audit history are retained.
        const r = await tx.document.updateMany({ where: { id, deletedAt: null }, data: { deletedAt: new Date(), deletedById: user.id, deleteReason: remarks } });
        if (r.count !== 1) throw badRequest("Document is already deleted");
        await logDoc(tx, "DELETE", actor, id, { reason: remarks, statusAtDeletion: d.status, mode: "soft-delete" }, meta);
        break;
      }
      case "RESTORE": {
        const r = await tx.document.updateMany({ where: { id, deletedAt: { not: null } }, data: { deletedAt: null, deletedById: null, deleteReason: null } });
        if (r.count !== 1) throw badRequest("Document is not deleted");
        await logDoc(tx, "RESTORE", actor, id, { remarks }, meta);
        break;
      }
    }
    return { ok: true };
  });
}

// ---------------------------------------------------------------------------
// Uploader: own history only (no file metadata, no storage keys, no links)
// ---------------------------------------------------------------------------

export async function myUploads(user: SessionUser, opts: { page?: number; status?: string }) {
  if (!can(user.role, "uploads.own")) throw forbidden();
  const page = Math.max(1, opts.page ?? 1);
  const pageSize = 20;
  const statusFilter: Prisma.DocumentWhereInput =
    opts.status === "pending" ? { status: { in: ["PENDING_REVIEW", "UNDER_REVIEW"] } }
    : opts.status === "approved" ? { status: { in: ["APPROVED", "SIGNED"] } }
    : opts.status === "rejected" ? { status: "REJECTED" } : {};
  // uploaderId = me is enforced here AND by RLS.
  const where: Prisma.DocumentWhereInput = { uploaderId: user.id, ...statusFilter };
  return withRls(rlsCtx(user), async (tx) => {
    const [total, rows, grouped] = await Promise.all([
      tx.document.count({ where }),
      tx.document.findMany({
        where, orderBy: { createdAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize,
        select: { id: true, documentNo: true, submissionRef: true, title: true, status: true, createdAt: true, rejectionRemarks: true, deletedAt: true, category: { select: { name: true } } },
      }),
      tx.document.groupBy({ by: ["status"], where: { uploaderId: user.id }, _count: { _all: true } }),
    ]);
    const c = (ss: DocumentStatus[]) => grouped.filter((g) => ss.includes(g.status)).reduce((a, g) => a + g._count._all, 0);
    const all = grouped.reduce((a, g) => a + g._count._all, 0);
    return {
      stats: { total: all, submitted: all, pending: c(["PENDING_REVIEW", "UNDER_REVIEW"]), approved: c(["APPROVED", "SIGNED"]), rejected: c(["REJECTED"]) },
      total, page, pages: Math.max(1, Math.ceil(total / pageSize)),
      items: rows.map((r) => ({
        documentNo: r.documentNo, submissionRef: r.submissionRef, title: r.title, category: r.category?.name ?? null, createdAt: r.createdAt,
        // Uploaders see only a simplified status
        status: r.deletedAt ? "REMOVED" : r.status === "ARCHIVED" ? "ARCHIVED" : r.status === "SIGNED" ? "APPROVED" : r.status,
        rejectionRemarks: r.status === "REJECTED" ? r.rejectionRemarks : null,
      })),
    };
  });
}

export function isUuid(s: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
}
