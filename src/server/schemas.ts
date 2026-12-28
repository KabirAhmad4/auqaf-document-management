import { z } from "zod";

const opt = (max = 300) => z.string().trim().max(max).optional().nullable();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal("")).transform((v) => v || null);

export const uploadFieldsSchema = z.object({
  title: z.string().trim().min(3, "title is required").max(250),
  description: z.string().trim().min(3, "description is required").max(4000),
  categoryId: z.string().uuid().optional().nullable().or(z.literal("")).transform((v) => v || null),
  referenceNo: opt(100),
  documentDate: date,
  department: opt(150),
  officeLocation: opt(150),
  remarks: opt(2000),
});

export const metadataSchema = uploadFieldsSchema.partial();

export const workflowSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("UNDER_REVIEW"), remarks: opt(2000) }),
  z.object({ action: z.literal("APPROVE"), remarks: opt(2000) }),
  z.object({ action: z.literal("REJECT"), remarks: z.string().trim().min(3, "remarks are required").max(2000) }),
  z.object({ action: z.literal("SIGN"), remarks: opt(2000), designation: opt(120) }),
  z.object({ action: z.literal("REVOKE_SIGNATURE"), remarks: z.string().trim().min(3).max(2000) }),
  z.object({ action: z.literal("ARCHIVE"), remarks: opt(2000) }),
  z.object({ action: z.literal("UNARCHIVE") }),
  z.object({ action: z.literal("SET_VISIBILITY"), visible: z.boolean() }),
  z.object({ action: z.literal("DELETE"), remarks: z.string().trim().min(3, "a reason is required").max(2000) }),
  z.object({ action: z.literal("RESTORE"), remarks: opt(2000) }),
]);

export const docQuerySchema = z.object({
  q: z.string().max(200).optional(),
  status: z.enum(["PENDING_REVIEW", "UNDER_REVIEW", "APPROVED", "SIGNED", "REJECTED", "ARCHIVED", "DELETED"]).optional().or(z.literal("")).transform((v) => v || undefined),
  categoryId: z.string().uuid().optional().or(z.literal("")).transform((v) => v || undefined),
  uploaderId: z.string().uuid().optional().or(z.literal("")).transform((v) => v || undefined),
  from: z.string().optional(),
  to: z.string().optional(),
  month: z.string().optional(),
  year: z.string().optional(),
  sort: z.enum(["createdAt", "title", "documentNo", "signedAt"]).optional(),
  dir: z.enum(["asc", "desc"]).optional(),
  page: z.coerce.number().int().min(1).max(100000).optional(),
  pageSize: z.coerce.number().int().min(5).max(100).optional(),
});

export function parseQuery(sp: URLSearchParams | Record<string, string | string[] | undefined>) {
  const obj: Record<string, string> = {};
  if (sp instanceof URLSearchParams) sp.forEach((v, k) => (obj[k] = v));
  else for (const [k, v] of Object.entries(sp)) if (typeof v === "string") obj[k] = v;
  const r = docQuerySchema.safeParse(obj);
  return r.success ? r.data : {};
}

export const settingsSchema = z.object({
  allowedExtensions: z.array(z.string().regex(/^[a-z0-9]{1,10}$/)).min(1).max(50),
  maxFileSizeMb: z.number().int().min(1).max(1024),
  maxFilesPerSubmission: z.number().int().min(1).max(50),
  zipEnabled: z.boolean(),
  sessionIdleMinutes: z.number().int().min(5).max(240),
  departmentName: z.string().trim().min(3).max(200),
}).partial();

export const categorySchema = z.object({
  name: z.string().trim().min(2).max(100),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{2,20}$/),
  isActive: z.boolean().optional(),
});
