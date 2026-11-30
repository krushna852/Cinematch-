import { NextResponse } from "next/server";
import { ApiError, assertSameOrigin, handle } from "@/lib/http/api";
import { identityFromRequest, revokeSession, verifyCsrf } from "@/lib/security/identity";
import { getRepo } from "@/lib/store/backend";

export const POST = handle(async (req, _c, requestId) => {
  assertSameOrigin(req);
  const id = await identityFromRequest(req);
  if (id.kind !== "user" || !id.subject) throw new ApiError(401, "unauthenticated", "Not signed in.");
  if (!verifyCsrf(id.subject, req.headers.get("x-csrf-token"))) throw new ApiError(403, "csrf_invalid", "Missing or invalid CSRF token.");
  const all = req.nextUrl.searchParams.get("all") === "1";
  if (all) await getRepo().audit(id.subject, "auth.logout_all", { type: "user", id: id.userId! }, undefined, requestId);
  const res = new NextResponse(null, { status: 204 });
  await revokeSession(req, res, all);
  return res;
});
