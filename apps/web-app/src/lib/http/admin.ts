import "server-only";
import type { NextRequest } from "next/server";
import { ApiError, assertSameOrigin, rateLimit, requirePermission } from "./api";
import { verifyCsrf, type Identity, type Permission } from "@/lib/security/identity";

/** Admin mutation guard: origin + permission (server-side role check) + subject-bound CSRF + rate limit. */
export async function adminWrite(req: NextRequest, permission: Permission): Promise<Identity & { userId: string; subject: string }> {
  assertSameOrigin(req);
  const id = await requirePermission(req, permission);
  if (!id.subject || !verifyCsrf(id.subject, req.headers.get("x-csrf-token"))) throw new ApiError(403, "csrf_invalid", "Missing or invalid CSRF token.");
  await rateLimit(`admin:${id.subject}`, 120, 60);
  return id as Identity & { userId: string; subject: string };
}
