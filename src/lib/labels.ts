export const STATUS_LABELS: Record<string, string> = {
  PENDING_REVIEW: "Pending Review",
  UNDER_REVIEW: "Under Review",
  APPROVED: "Approved",
  SIGNED: "Signed by Zonal Administrator",
  REJECTED: "Rejected",
  ARCHIVED: "Archived",
  REMOVED: "Removed by Administrator",
  DELETED: "Deleted (recoverable)",
};

export function fmtBytes(n: number | bigint) {
  const v = Number(n);
  if (v < 1024) return `${v} B`;
  if (v < 1048576) return `${(v / 1024).toFixed(1)} KB`;
  return `${(v / 1048576).toFixed(1)} MB`;
}
