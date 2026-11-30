import { z } from "zod";
import { adminWrite } from "@/lib/http/admin";
import { handle, json, parseBody, requirePermission } from "@/lib/http/api";
import { FLAG_KEYS, flagState } from "@/lib/services/flags";
import { getAdminRepo } from "@/lib/store/backend";
import { getRepo } from "@/lib/store/backend";

export const GET = handle(async (req) => {
  await requirePermission(req, "admin.settings");
  return json({ items: await flagState() });
});

const body = z.object({ key: z.enum(FLAG_KEYS), enabled: z.boolean() });

export const PUT = handle(async (req, _c, requestId) => {
  const actor = await adminWrite(req, "admin.settings");
  const { key, enabled } = await parseBody(req, body);
  const before = (await flagState()).find((f) => f.key === key)!.enabled;
  await getAdminRepo().setFlag(key, enabled, actor.subject);
  await getRepo().audit(actor.subject, "admin.flag_set", { type: "flag", id: key }, { before, after: enabled }, requestId);
  return json({ items: await flagState() });
});
