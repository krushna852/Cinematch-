import { z } from "zod";
import { adminWrite } from "@/lib/http/admin";
import { handle, json, parseBody, requirePermission } from "@/lib/http/api";
import { getAdminRepo } from "@/lib/store/backend";
import { getRepo } from "@/lib/store/backend";

export const GET = handle(async (req) => {
  await requirePermission(req, "admin.users");
  return json({ ...await getAdminRepo().userSummary(), note: "Aggregates only. Individual accounts and emails are not shown here." });
});

const eraseBody = z.object({ userId: z.string().regex(/^[A-Za-z0-9._-]{1,64}$/, "userId has invalid characters"), confirm: z.literal("ERASE") });

/** Destructive: erases one signed-in user's behavioural data. Super admin only; needs the typed confirmation word. */
export const DELETE = handle(async (req, _c, requestId) => {
  const actor = await adminWrite(req, "admin.privacy");
  const { userId } = await parseBody(req, eraseBody);
  const subject = `u:${userId}`;
  const deleted = await getAdminRepo().eraseSubject(subject);
  await getAdminRepo().recordPrivacyRequest(subject, "admin_erasure", actor.subject);
  await getRepo().audit(actor.subject, "admin.user_data_erase", { type: "user", id: userId }, { deleted }, requestId);
  return json({ userId, deleted });
});
