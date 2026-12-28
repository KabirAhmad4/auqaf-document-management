export const TIMEZONE = "Asia/Karachi";
const PKT_OFFSET_MS = 5 * 60 * 60 * 1000; // Pakistan Standard Time, UTC+5, no DST

function karachiParts(d: Date) {
  const k = new Date(d.getTime() + PKT_OFFSET_MS);
  return { y: k.getUTCFullYear(), m: k.getUTCMonth(), d: k.getUTCDate() };
}

/** Start of the Asia/Karachi calendar day containing `d`, as a UTC instant. */
export function karachiDayStart(d = new Date()): Date {
  const p = karachiParts(d);
  return new Date(Date.UTC(p.y, p.m, p.d) - PKT_OFFSET_MS);
}

export function karachiMonthStart(d = new Date(), offsetMonths = 0): Date {
  const p = karachiParts(d);
  return new Date(Date.UTC(p.y, p.m + offsetMonths, 1) - PKT_OFFSET_MS);
}

export function karachiYear(d = new Date()): number {
  return karachiParts(d).y;
}

/** Parse a yyyy-mm-dd string as a Karachi calendar day start. */
export function parseKarachiDate(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) - PKT_OFFSET_MS);
}

const dtFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIMEZONE, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true,
});
const dFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TIMEZONE, day: "2-digit", month: "short", year: "numeric" });
const tFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TIMEZONE, hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true });

export const fmtDateTime = (d: Date | string | null | undefined) => (d ? dtFmt.format(new Date(d)) : "—");
export const fmtDate = (d: Date | string | null | undefined) => (d ? dFmt.format(new Date(d)) : "—");
export const fmtTime = (d: Date | string | null | undefined) => (d ? tFmt.format(new Date(d)) : "—");
/** For @db.Date columns (stored as UTC midnight). */
export const fmtPlainDate = (d: Date | string | null | undefined) =>
  d ? new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "2-digit", month: "short", year: "numeric" }).format(new Date(d)) : "—";
