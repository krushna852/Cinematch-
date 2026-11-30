import { NextResponse } from "next/server";
import { ApiError, assertSameOrigin, handle, rateLimit } from "@/lib/http/api";
import { rotateSession } from "@/lib/auth/session-service";
import { identityFromRequest, verifyCsrf } from "@/lib/security/identity";

/** Rotates the session id and renews its lifetime. The previous id stops working at once. Requires a signed-in user and the CSRF token. */
export const POST = handle(async (req, _c, requestId) => {
  assertSameOrigin(req);
  const id = await identityFromRequest(req);
  if (id.kind !== "user" || !id.subject || !id.userId) throw new ApiError(401, "unauthenticated", "Not signed in.");
  if (!verifyCsrf(id.subject, req.headers.get("x-csrf-token"))) throw new ApiError(403, "csrf_invalid", "Missing or invalid CSRF token.");
  await rateLimit(`refresh:${id.subject}`, 20, 600);
  const res = new NextResponse(null, { status: 204 });
  await rotateSession(req, res, id.userId, requestId);
  return res;
});
