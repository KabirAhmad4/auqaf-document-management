import { api, json } from "@/lib/http";
import { requireApiUser } from "@/lib/auth";
import { storageOverview } from "@/server/storage-overview";

export const GET = api(async () => json(await storageOverview(await requireApiUser())));
