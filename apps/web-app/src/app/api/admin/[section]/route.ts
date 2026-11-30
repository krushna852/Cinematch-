import { ApiError, handle, json, requirePermission } from "@/lib/http/api";
import { catalogueSummary, engagementSummary, mediaHealth, modelRegistry, searchSummary, syncStatus, systemHealth } from "@/lib/services/admin-data";
import { getAdminRepo } from "@/lib/store/backend";
import type { Permission } from "@/lib/security/identity";

/** Read-only admin data. Every section declares its own permission; the check runs before any data is touched. */
const SECTIONS: Record<string, { permission: Permission; load: () => unknown | Promise<unknown> }> = {
  catalogue: { permission: "admin.catalog", load: catalogueSummary },
  sync: { permission: "admin.ops", load: syncStatus },
  media: { permission: "admin.media", load: mediaHealth },
  analytics: { permission: "admin.analytics", load: async () => ({ engagement: await engagementSummary(), search: await searchSummary() }) },
  privacy: { permission: "admin.privacy", load: async () => ({ requests: await getAdminRepo().privacyRequests(100), counts: await getAdminRepo().privacyCounts() }) },
  health: { permission: "admin.ops", load: systemHealth },
  models: { permission: "admin.ml", load: modelRegistry },
};

export const GET = handle<{ section: string }>(async (req, ctx) => {
  const { section } = await ctx.params;
  const def = Object.hasOwn(SECTIONS, section) ? SECTIONS[section] : undefined;
  if (!def) throw new ApiError(404, "not_found", "Unknown admin section.");
  await requirePermission(req, def.permission);
  return json(await def.load());
});
