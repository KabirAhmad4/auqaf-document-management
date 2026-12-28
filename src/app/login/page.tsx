import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { LoginForm } from "@/components/LoginForm";
import { LangSwitch } from "@/components/LangSwitch";
import { getDict, getLocale } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  if (await getSessionUser()) redirect("/dashboard");
  const sp = await searchParams;
  const t = await getDict();
  const locale = await getLocale();
  return (
    <div className="login-page">
      <section className="login-hero">
        <img src="/auqaf-logo.png" alt="Auqaf Department logo" />
        <div className="gov-strip">{t["app.gov"]}</div>
        <h1>{t["app.name"]}</h1>
        <div className="sub">{t["app.short"]}</div>
        <p style={{ maxWidth: 420, opacity: 0.85, marginTop: 18, fontSize: "0.9rem" }}>{t["app.dept"]}</p>
      </section>
      <section className="login-form-wrap">
        <div className="login-card">
          <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 10 }}><LangSwitch current={locale} label={t["lang.switch"]} /></div>
          <h2 style={{ fontSize: "1.35rem" }}>{t["login.title"]}</h2>
          <p className="muted small" style={{ marginTop: -6, marginBottom: 18 }}>{t["login.sub"]}</p>
          <LoginForm t={t} notice={sp.expired ? t["login.expired"] : undefined} />
          <p className="small" style={{ marginTop: 18, textAlign: "center" }}><a href="/privacy">Privacy policy</a></p>
        </div>
      </section>
    </div>
  );
}
