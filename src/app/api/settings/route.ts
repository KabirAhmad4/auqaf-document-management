import { api, badRequest, clientMeta, json } from "@/lib/http";
import { requireApiUser, rlsCtx, actorOf } from "@/lib/auth";
import { withRls } from "@/lib/prisma";
import { logAdmin } from "@/lib/audit";
import { getSettings } from "@/lib/settings";
import { FILE_TYPES } from "@/lib/filetypes";
import { settingsSchema } from "@/server/schemas";

export const GET = api(async () => {
  const user = await requireApiUser();
  return json(await withRls(rlsCtx(user), (tx) => getSettings(tx)));
});

export const PUT = api(async (req) => {
  const user = await requireApiUser("settings.manage");
  const b = settingsSchema.parse(await req.json());
  if (b.allowedExtensions?.some((e) => !FILE_TYPES[e])) throw badRequest("Unknown file type in allowed extensions");
  return json(
    await withRls(rlsCtx(user), async (tx) => {
      const before = await getSettings(tx);
      for (const [key, value] of Object.entries(b)) {
        await tx.systemSetting.upsert({ where: { key }, create: { key, value: value as never, updatedById: user.id }, update: { value: value as never, updatedById: user.id } });
      }
      const changes = Object.fromEntries(Object.keys(b).map((k) => [k, { from: before[k as keyof typeof before], to: b[k as keyof typeof b] }]));
      await logAdmin(tx, "SETTINGS_UPDATE", actorOf(user), null, changes as never, clientMeta(req));
      return getSettings(tx);
    }),
  );
});
