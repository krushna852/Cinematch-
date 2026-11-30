import { z } from "zod";
import { adminWrite } from "@/lib/http/admin";
import { handle, json, parseBody, requirePermission } from "@/lib/http/api";
import { ANNOUNCEMENT_MAX } from "@/lib/services/flags";
import { getAdminRepo } from "@/lib/store/backend";
import { getRepo } from "@/lib/store/backend";

export const GET = handle(async (req) => {
  await requirePermission(req, "admin.settings");
  return json({ announcement: await getAdminRepo().getSetting("announcement") });
});

// Plain text only: no control characters, no angle brackets. It is rendered as text, never as HTML.
const body = z.object({
  key: z.literal("announcement"),
  value: z
    .string()
    .trim()
    .max(ANNOUNCEMENT_MAX)
    .refine((v) => !/[\u0000-\u001f<>]/.test(v), "Plain text only (no control characters or angle brackets)"),
});

export const PUT = handle(async (req, _c, requestId) => {
  const actor = await adminWrite(req, "admin.settings");
  const { key, value } = await parseBody(req, body);
  const before = await getAdminRepo().getSetting(key);
  await getAdminRepo().setSetting(key, value, actor.subject);
  await getRepo().audit(actor.subject, "admin.setting_set", { type: "setting", id: key }, { before, after: value || null }, requestId);
  return json({ announcement: await getAdminRepo().getSetting(key) });
});
