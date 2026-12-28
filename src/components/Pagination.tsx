import Link from "next/link";

export function Pagination({ page, pages, total, base, params }: { page: number; pages: number; total: number; base: string; params: Record<string, string | undefined> }) {
  const href = (p: number) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v && k !== "page") sp.set(k, v);
    sp.set("page", String(p));
    return `${base}?${sp.toString()}`;
  };
  return (
    <div className="actions" style={{ justifyContent: "space-between", alignItems: "center", marginTop: 12 }}>
      <span className="muted small">{total} record(s) — page {page} of {pages}</span>
      <div className="actions">
        {page > 1 ? <Link className="btn secondary sm" href={href(page - 1)}>← Previous</Link> : null}
        {page < pages ? <Link className="btn secondary sm" href={href(page + 1)}>Next →</Link> : null}
      </div>
    </div>
  );
}
