import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { ApiError, assertSameOrigin, clientKey, handle, parseBody, rateLimit } from "@/lib/http/api";
import { devLoginBody } from "@/lib/http/schemas";
import { createMockSession, identityFromRequest, type Role } from "@/lib/security/identity";
import { getRepo } from "@/lib/store/backend";

/**
 * LOCAL TEST AUTHENTICATION ONLY (AUTH_PROVIDER=dev-mock, APP_ENV != production).
 * This is not InsForge auth. It exists so role gating, session revocation and the guest merge can be
 * tested without cloud credentials. In every other configuration this route does not exist (404).
 */
export const POST = handle(async (req, _c, requestId) => {
  const env = getEnv();
  if (env.AUTH_PROVIDER !== "dev-mock" || env.APP_ENV === "production") throw new ApiError(404, "not_found", "Not found.");
  assertSameOrigin(req);
  // The Chromium E2E sweep creates more than 30 mock personas per minute from one
  // loopback IP. Raise ONLY its explicitly marked development test-server quota;
  // ordinary local mock login remains 30/min and real OAuth/OTP rates are unchanged.
  const mockLimit = process.env.CINEMATCH_E2E_TEST_SERVER === "1" && env.APP_ENV === "development" ? 300 : 30;
  await rateLimit(`devlogin:${clientKey(req)}`, mockLimit, 60);
  const { persona } = await parseBody(req, devLoginBody);
  const userId = `dev-${persona}`;
  const repo = getRepo();
  if (persona !== "member") await repo.grantRole(userId, persona as Role, "dev-mock");
  const guest = await identityFromRequest(req);
  const merge = guest.kind === "guest" && guest.subject ? await repo.mergeGuest(guest.subject, `u:${userId}`) : null;
  await repo.audit(`u:${userId}`, "auth.dev_mock_login", { type: "user", id: userId }, { persona }, requestId);
  const res = NextResponse.json({ ok: true, userId, persona, merge, notice: "dev-mock authentication (local testing only)" });
  await createMockSession(userId, res);
  return res;
});
