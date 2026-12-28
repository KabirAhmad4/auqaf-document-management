import { requirePageUser, rlsCtx } from "@/lib/auth";
import { withRls } from "@/lib/prisma";
import { getSettings, effectiveExtensions } from "@/lib/settings";
import { UploadForm } from "@/components/UploadForm";
import { getDict } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function UploadPage() {
  const user = await requirePageUser("document.upload");
  const { settings, categories } = await withRls(rlsCtx(user), async (tx) => ({
    settings: await getSettings(tx),
    categories: await tx.documentCategory.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  }));
  const t = await getDict();
  return (
    <>
      <div className="page-head"><div><h1>{t["upload.title"]}</h1><div className="muted">{t["upload.sub"]}</div></div></div>
      <UploadForm t={t} categories={categories} uploaderName={`${user.fullName} (${user.designation})`} allowed={effectiveExtensions(settings)} maxMb={settings.maxFileSizeMb} maxFiles={settings.maxFilesPerSubmission} />
    </>
  );
}
