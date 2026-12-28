import { STATUS_LABELS } from "@/lib/labels";

export function StatusBadge({ status }: { status: string }) {
  return <span className={`badge b-${status}`}>{STATUS_LABELS[status] ?? status}</span>;
}
