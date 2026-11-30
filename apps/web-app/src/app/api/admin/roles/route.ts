import { adminWrite } from "@/lib/http/admin";
import { ApiError, handle, json, parseBody, requirePermission } from "@/lib/http/api";
import { roleBody } from "@/lib/http/schemas";
import { getRepo } from "@/lib/store/backend";

export const GET = handle(async (req) => {
  await requirePermission(req, "admin.roles");
  return json({ items: await getRepo().allRoles() });
});

export const POST = handle(async (req, _c, requestId) => {
  const actor = await adminWrite(req, "admin.roles");
  const { userId, role } = await parseBody(req, roleBody);
  await getRepo().grantRole(userId, role, actor.userId);
  await getRepo().audit(actor.subject, "admin.role_grant", { type: "user", id: userId }, { role }, requestId);
  return json({ userId, role, granted: true });
});

export const DELETE = handle(async (req, _c, requestId) => {
  const actor = await adminWrite(req, "admin.roles");
  const { userId, role } = await parseBody(req, roleBody);
  try {
    await getRepo().revokeRole(userId, role);
  } catch (e) {
    throw new ApiError(409, "last_super_admin", e instanceof Error ? e.message : "Cannot revoke.");
  }
  await getRepo().audit(actor.subject, "admin.role_revoke", { type: "user", id: userId }, { role }, requestId);
  return json({ userId, role, granted: false });
});
