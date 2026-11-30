import { handle, json, requirePermission } from "@/lib/http/api";
import { getRepo } from "@/lib/store/backend";

export const GET = handle(async (req) => {
  await requirePermission(req, "admin.audit");
  return json({ items: await getRepo().auditLogs(200) });
});
