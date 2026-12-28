/** Public base URL. On Vercel it falls back to the project's production address when APP_URL is not set. */
export function appUrl(): string {
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return (process.env.APP_URL || (vercel ? `https://${vercel}` : "")).replace(/\/$/, "");
}
