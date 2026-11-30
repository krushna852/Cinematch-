import { z } from "zod";
import { adminWrite } from "@/lib/http/admin";
import { handle, json, parseBody } from "@/lib/http/api";
import { getAdminRepo, getRepo } from "@/lib/store/backend";

/** Retention windows (days / seconds). The floors are enforced again by the data layer; the defaults are shown on the health page. */
const RETENTION_DEFAULTS = { guestIdleDays: 180, sessionGraceDays: 7, rateLimitSeconds: 7200 } as const;

const body = z.object({
  confirm: z.literal("PURGE"),
  guestIdleDays: z.number().int().min(30).max(3650).default(RETENTION_DEFAULTS.guestIdleDays),
  sessionGraceDays: z.number().int().min(1).max(365).default(RETENTION_DEFAULTS.sessionGraceDays),
  rateLimitSeconds: z.number().int().min(60).max(604800).default(RETENTION_DEFAULTS.rateLimitSeconds),
});

/** Runs the retention purge now. Needs the privacy permission (super_admin only), CSRF, same origin and a typed confirmation; the result is audited. */
export const POST = handle(async (req, _c, requestId) => {
  const actor = await adminWrite(req, "admin.privacy");
  const policy = await parseBody(req, body);
  const { confirm: _confirm, ...window } = policy;
  const deleted = await getAdminRepo().purgeExpired(window);
  await getRepo().audit(actor.subject, "admin.retention_purge", { type: "maintenance", id: "retention" }, { policy: window, deleted }, requestId);
  return json({ deleted, policy: window });
});
