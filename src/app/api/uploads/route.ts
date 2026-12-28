import { z } from "zod";
import { api, json } from "@/lib/http";
import { requireApiUser } from "@/lib/auth";
import { startStage } from "@/server/uploads";

const schema = z.object({ filename: z.string().min(1).max(250), size: z.number().int().positive() });

/** Step 1 of an upload: register a file and get its chunk plan. */
export const POST = api(async (req) => {
  const user = await requireApiUser();
  const b = schema.parse(await req.json());
  return json(await startStage(user, b.filename, b.size), { status: 201 });
});
