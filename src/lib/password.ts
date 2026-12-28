import bcrypt from "bcryptjs";
import { createHash, randomBytes } from "node:crypto";

const COST = 12;

export const hashPassword = (pw: string) => bcrypt.hash(pw, COST);
export const verifyPassword = (pw: string, hash: string) => bcrypt.compare(pw, hash);

// Constant-ish time dummy hash for unknown usernames (prevents user enumeration by timing)
let dummyHash: Promise<string> | null = null;
export const dummyVerify = async (pw: string) => {
  dummyHash ??= bcrypt.hash("dummy-password-for-timing", COST);
  await bcrypt.compare(pw, await dummyHash);
  return false;
};

/** Only Zonal Administrator accounts need a strong password; other users may have any password (department decision). */
export const needsStrongPassword = (role: string) => role === "SUPER_ADMIN";

export function passwordPolicyErrors(pw: string, role: string): string[] {
  if (!needsStrongPassword(role)) return [];
  const errs: string[] = [];
  if (pw.length < 10) errs.push("at least 10 characters");
  if (pw.length > 128) errs.push("at most 128 characters");
  if (!/[a-z]/.test(pw)) errs.push("a lower-case letter");
  if (!/[A-Z]/.test(pw)) errs.push("an upper-case letter");
  if (!/[0-9]/.test(pw)) errs.push("a digit");
  if (!/[^A-Za-z0-9]/.test(pw)) errs.push("a symbol");
  return errs;
}

export const randomToken = () => randomBytes(32).toString("base64url");
export const sha256 = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");
