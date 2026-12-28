import type { Tx } from "./prisma";
import { DEFAULT_ALLOWED_EXTENSIONS } from "./filetypes";

export type AppSettings = {
  allowedExtensions: string[];
  maxFileSizeMb: number;
  maxFilesPerSubmission: number;
  zipEnabled: boolean;
  sessionIdleMinutes: number;
  departmentName: string;
};

export const DEFAULT_SETTINGS: AppSettings = {
  allowedExtensions: DEFAULT_ALLOWED_EXTENSIONS,
  maxFileSizeMb: 50,
  maxFilesPerSubmission: 10,
  zipEnabled: false,
  sessionIdleMinutes: 30,
  departmentName: "Auqaf & Religious Affairs Department – Rawalpindi Zone",
};

export async function getSettings(tx: Tx): Promise<AppSettings> {
  const rows = await tx.systemSetting.findMany();
  const s: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const r of rows) if (r.key in DEFAULT_SETTINGS) s[r.key] = r.value;
  return s as AppSettings;
}

/** Effective allowed extensions: zip only if the administrator enabled it. */
export function effectiveExtensions(s: AppSettings): string[] {
  const exts = s.allowedExtensions.filter((e) => e !== "zip");
  return s.zipEnabled ? [...exts, "zip"] : exts;
}
