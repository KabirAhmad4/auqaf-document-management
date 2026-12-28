import { redirect } from "next/navigation";
import { requirePageUser } from "@/lib/auth";
import { canViewStorage, storageOverview } from "@/server/storage-overview";
import { fmtBytes } from "@/lib/labels";
import { getDict } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function StoragePage() {
  const user = await requirePageUser();
  if (!canViewStorage(user)) redirect("/dashboard?denied=1");
  const t = await getDict();
  const d = await storageOverview(user);
  const pct = d.drive?.limit ? Math.round((d.drive.usage / d.drive.limit) * 100) : null;
  const max = Math.max(1, ...d.categories.map((c) => c.bytes));
  return (
    <>
      <div className="page-head"><div><h1>{t["storage.title"]}</h1><div className="muted">{t["storage.sub"]}</div></div></div>
      {d.driveError ? <div className="alert warn">{d.driveError}</div> : null}
      {!d.driveConnected ? <div className="alert warn">{t["storage.notConnected"]}</div> : null}
      <div className="grid stats">
        <div className="stat gold"><div className="label">{t["storage.free"]}</div><div className="value">{d.drive?.free != null ? fmtBytes(d.drive.free) : "—"}</div></div>
        <div className="stat"><div className="label">{t["storage.used"]}</div><div className="value">{d.drive ? fmtBytes(d.drive.usage) : "—"}</div></div>
        <div className="stat"><div className="label">{t["storage.total"]}</div><div className="value">{d.drive?.limit ? fmtBytes(d.drive.limit) : "—"}</div></div>
        <div className="stat"><div className="label">{d.scopeLabel}</div><div className="value">{d.totals.docs} · {fmtBytes(d.totals.bytes)}</div></div>
      </div>
      {pct != null ? (
        <div className="card" style={{ marginBottom: 16 }}>
          <h2>{t["storage.account"]}{d.drive?.email ? ` — ${d.drive.email}` : ""}</h2>
          <div className="progress" style={{ height: 16 }}><div style={{ width: `${pct}%`, background: pct > 85 ? "var(--red)" : undefined }} /></div>
          <div className="hint">{pct}% {t["storage.usedOf"]} {fmtBytes(d.drive!.limit!)}</div>
        </div>
      ) : null}
      <div className="card"><h2>{t["storage.byCategory"]} <span className="muted small">({d.scopeLabel})</span></h2>
        <div className="table-wrap"><table><thead><tr><th>{t["common.category"]}</th><th>{t["storage.docs"]}</th><th>{t["storage.size"]}</th><th style={{ width: "40%" }}></th></tr></thead><tbody>
          {d.categories.map((c) => (
            <tr key={c.name}><td>{c.name}</td><td>{c.docs}</td><td>{fmtBytes(c.bytes)}</td>
              <td><div className="progress" style={{ marginTop: 4 }}><div style={{ width: `${Math.round((c.bytes / max) * 100)}%` }} /></div></td></tr>))}
        </tbody></table></div></div>
    </>
  );
}
