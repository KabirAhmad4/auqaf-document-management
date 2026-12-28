import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { needsStrongPassword } from "@/lib/password";
import { PasswordForm } from "@/components/PasswordForm";

export const dynamic = "force-dynamic";

export default async function ChangePasswordPage() {
  const u = await getSessionUser();
  if (!u) redirect("/login");
  return (
    <div className="login-form-wrap" style={{ minHeight: "100vh", background: "var(--bg)" }}>
      <div className="card" style={{ maxWidth: 480, width: "100%" }}>
        <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 14 }}>
          <img src="/auqaf-logo.png" alt="Auqaf logo" style={{ width: 54 }} />
          <div><h2 style={{ margin: 0 }}>Change Password</h2><div className="muted small">{u.fullName} — {u.designation}</div></div>
        </div>
        {u.mustChangePassword ? <div className="alert warn">For security, you must set a new password before using the system.</div> : null}
        <PasswordForm forced={u.mustChangePassword} strict={needsStrongPassword(u.role)} />
        {!u.mustChangePassword ? <p><a href="/dashboard">← Back to dashboard</a></p> : null}
      </div>
    </div>
  );
}
