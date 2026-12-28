import { requirePageUser } from "@/lib/auth";
import { navFor, ROLE_LABELS } from "@/lib/rbac";
import { withRls } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { rlsCtx } from "@/lib/auth";
import { getDict, getLocale } from "@/lib/i18n";
import { listPasswordRequests } from "@/server/users";
import { Shell } from "@/components/Shell";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePageUser();
  const settings = await withRls(rlsCtx(user), (tx) => getSettings(tx));
  const [t, locale] = [await getDict(), await getLocale()];
  const requests = user.role === "SUPER_ADMIN" ? (await listPasswordRequests(user)).length : 0;
  const nav = navFor(user.role, user.designationType).map((n) => ({ ...n, label: (t as Record<string, string>)[n.key] ?? n.label, badge: n.key === "nav.users" ? requests : 0 }));
  return (
    <Shell nav={nav} user={{ fullName: user.fullName, designation: user.designation, roleLabel: ROLE_LABELS[user.role] }} idleMinutes={user.remember ? 0 : settings.sessionIdleMinutes} appTitle={t["app.full"]} locale={locale} labels={{ tz: t["shell.tz"], idle: t["shell.idle"], password: t["nav.password"], logout: t["nav.logout"], lang: t["lang.switch"], short: t["app.short"], name: t["app.name"] }} dept={settings.departmentName}>
        {children}
      </Shell>
  );
}
