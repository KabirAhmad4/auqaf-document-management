"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { LangSwitch } from "./LangSwitch";

type Nav = { href: string; label: string; key: string; badge?: number };
const ICONS: Record<string, string> = {
  "nav.dashboard": "▦", "nav.upload": "⇪", "nav.allDocuments": "▤", "nav.myUploads": "◷", "nav.pending": "⏳",
  "nav.signed": "✔", "nav.categories": "◈", "nav.storage": "🗄", "nav.users": "👥", "nav.logs": "☰", "nav.reports": "⎙", "nav.settings": "⚙",
};

type Labels = { tz: string; idle: string; password: string; logout: string; lang: string; short: string; name: string };

export function Shell({ nav, user, idleMinutes, appTitle, dept, locale, labels, children }: {
  nav: Nav[]; user: { fullName: string; designation: string; roleLabel: string }; idleMinutes: number; appTitle: string; dept: string; locale: "en" | "ur"; labels: Labels; children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [warn, setWarn] = useState(false);
  const path = usePathname();
  const sp = useSearchParams();
  const last = useRef(Date.now());

  const logout = async (expired = false) => {
    await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }).catch(() => {});
    window.location.href = expired ? "/login?expired=1" : "/login";
  };

  // Automatic logout after inactivity (server also enforces the idle timeout).
  useEffect(() => {
    if (!idleMinutes) return; // "Keep me signed in"
    const bump = () => { last.current = Date.now(); setWarn(false); };
    const evs = ["mousemove", "keydown", "click", "touchstart", "scroll"];
    evs.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const iv = setInterval(() => {
      const idle = (Date.now() - last.current) / 60000;
      if (idle >= idleMinutes) logout(true);
      else if (idle >= idleMinutes - 2) setWarn(true);
    }, 15000);
    return () => { evs.forEach((e) => window.removeEventListener(e, bump)); clearInterval(iv); };
  }, [idleMinutes]);

  useEffect(() => setOpen(false), [path]);

  const isActive = (href: string) => {
    const [p, q] = href.split("?");
    if (q) return path === p && sp.toString() === q;
    if (p === "/documents") return path.startsWith("/documents") && !sp.get("status");
    return path === p || path.startsWith(p + "/");
  };

  return (
    <div className="shell">
      <aside className={`sidebar ${open ? "open" : ""}`}>
        <div className="brand">
          <img src="/auqaf-logo.png" alt="Auqaf Department logo" />
          <div>
            <div className="t1">{labels.name}</div>
            <div className="t2">{labels.short}</div>
          </div>
        </div>
        <nav className="nav">
          {nav.map((n) => (
            <Link key={n.href} href={n.href} className={isActive(n.href) ? "active" : ""}>
              <span className="ico">{ICONS[n.key] ?? "•"}</span>{n.label}{n.badge ? <span className="badge" style={{ marginInlineStart: 8, background: "var(--gold)", color: "#2d2300" }}>{n.badge}</span> : null}
            </Link>
          ))}
          <Link href="/change-password" className={path === "/change-password" ? "active" : ""}><span className="ico">🔑</span>{labels.password}</Link>
          <a href="#" onClick={(e) => { e.preventDefault(); logout(); }}><span className="ico">⎋</span>{labels.logout}</a>
        </nav>
        <div className="sidebar-foot">
          <div className="who">{user.fullName}</div>
          <div>{user.designation}</div>
          <div className="role">{user.roleLabel}</div>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <button className="menu-btn" onClick={() => setOpen(!open)} aria-label="Toggle menu">☰</button>
          <div>
            <div className="title">{appTitle}</div>
            <div className="muted small">{dept}</div>
          </div>
          <div className="spacer" />
          <span className="muted small no-print">{labels.tz}</span>
          <LangSwitch current={locale} label={labels.lang} />
        </header>
        {warn ? <div className="alert warn" style={{ margin: "12px 24px 0" }}>{labels.idle}</div> : null}
        <main className="content">{children}</main>
      </div>
    </div>
  );
}
