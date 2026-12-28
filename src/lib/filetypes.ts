/**
 * File type registry. To support a new format, add an entry here and enable
 * it in Settings — no schema change needed.
 */
type Family = "pdf" | "png" | "jpeg" | "webp" | "tiff" | "ole2" | "ooxml" | "zip" | "text";

export type FileTypeDef = { ext: string; mime: string; family: Family; label: string; preview: "pdf" | "image" | "text" | null };

export const FILE_TYPES: Record<string, FileTypeDef> = {
  pdf: { ext: "pdf", mime: "application/pdf", family: "pdf", label: "PDF", preview: "pdf" },
  doc: { ext: "doc", mime: "application/msword", family: "ole2", label: "Word 97-2003", preview: null },
  docx: { ext: "docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", family: "ooxml", label: "Word", preview: null },
  xls: { ext: "xls", mime: "application/vnd.ms-excel", family: "ole2", label: "Excel 97-2003", preview: null },
  xlsx: { ext: "xlsx", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", family: "ooxml", label: "Excel", preview: null },
  csv: { ext: "csv", mime: "text/csv", family: "text", label: "CSV", preview: "text" },
  ppt: { ext: "ppt", mime: "application/vnd.ms-powerpoint", family: "ole2", label: "PowerPoint 97-2003", preview: null },
  pptx: { ext: "pptx", mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", family: "ooxml", label: "PowerPoint", preview: null },
  jpg: { ext: "jpg", mime: "image/jpeg", family: "jpeg", label: "JPEG image", preview: "image" },
  jpeg: { ext: "jpeg", mime: "image/jpeg", family: "jpeg", label: "JPEG image", preview: "image" },
  png: { ext: "png", mime: "image/png", family: "png", label: "PNG image", preview: "image" },
  webp: { ext: "webp", mime: "image/webp", family: "webp", label: "WebP image", preview: "image" },
  tif: { ext: "tif", mime: "image/tiff", family: "tiff", label: "TIFF image", preview: null },
  tiff: { ext: "tiff", mime: "image/tiff", family: "tiff", label: "TIFF image", preview: null },
  txt: { ext: "txt", mime: "text/plain", family: "text", label: "Text", preview: "text" },
  zip: { ext: "zip", mime: "application/zip", family: "zip", label: "ZIP archive", preview: null },
};

export const DEFAULT_ALLOWED_EXTENSIONS = ["pdf", "doc", "docx", "xls", "xlsx", "csv", "ppt", "pptx", "jpg", "jpeg", "png", "webp", "tif", "tiff", "txt"];

export function extensionOf(filename: string): string {
  const m = /\.([A-Za-z0-9]{1,10})$/.exec(filename);
  return m ? m[1].toLowerCase() : "";
}

const startsWith = (b: Uint8Array, sig: number[], offset = 0) => sig.every((v, i) => b[offset + i] === v);

function isUtf8Text(b: Uint8Array): boolean {
  const sample = b.subarray(0, Math.min(b.length, 64 * 1024));
  for (const byte of sample) if (byte === 0) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(sample.length === b.length ? sample : sample.subarray(0, sample.length - 4));
    return true;
  } catch {
    return false;
  }
}

/** Minimal ZIP central-directory scan for member names (no extraction). */
function zipHas(b: Uint8Array, needle: string): boolean {
  const n = new TextEncoder().encode(needle);
  outer: for (let i = 0; i <= b.length - n.length; i++) {
    for (let j = 0; j < n.length; j++) if (b[i + j] !== n[j]) continue outer;
    return true;
  }
  return false;
}

/** Verifies that the actual bytes match the claimed extension's format. */
export function contentMatches(buf: Uint8Array, ext: string): boolean {
  const def = FILE_TYPES[ext];
  if (!def || buf.length === 0) return false;
  switch (def.family) {
    case "pdf": return startsWith(buf, [0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-
    case "png": return startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case "jpeg": return startsWith(buf, [0xff, 0xd8, 0xff]);
    case "webp": return startsWith(buf, [0x52, 0x49, 0x46, 0x46]) && startsWith(buf, [0x57, 0x45, 0x42, 0x50], 8);
    case "tiff": return startsWith(buf, [0x49, 0x49, 0x2a, 0x00]) || startsWith(buf, [0x4d, 0x4d, 0x00, 0x2a]);
    case "ole2": return startsWith(buf, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    case "ooxml": {
      if (!startsWith(buf, [0x50, 0x4b, 0x03, 0x04])) return false;
      if (!zipHas(buf, "[Content_Types].xml")) return false;
      const dir = ext === "docx" ? "word/" : ext === "xlsx" ? "xl/" : "ppt/";
      return zipHas(buf, dir);
    }
    case "zip": return startsWith(buf, [0x50, 0x4b, 0x03, 0x04]) || startsWith(buf, [0x50, 0x4b, 0x05, 0x06]);
    case "text": return isUtf8Text(buf);
  }
}

/** Sanitise an original filename for metadata/Content-Disposition (never used as a storage path). */
export function safeFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "file";
  return base.replace(/[\u0000-\u001f\u007f"<>|:*?]/g, "_").slice(0, 200) || "file";
}
