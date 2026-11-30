import { NextResponse, type NextRequest } from "next/server";
import { getEnv } from "@/lib/env";
import { clientKey, handle, rateLimit } from "@/lib/http/api";
import { clearFlowCookie, OAUTH_COOKIE, readFlowCookie } from "@/lib/auth/oauth-flow";
import { getAuthProvider } from "@/lib/auth/provider";
import { establishSession } from "@/lib/auth/session-service";
import { AuthAdapterError } from "@/lib/auth/insforge-auth";

const back = (path: string, error?: string) => {
  const url = new URL(error ? `/signin?error=${encodeURIComponent(error)}` : path, getEnv().APP_ORIGIN);
  const res = NextResponse.redirect(url, 303);
  clearFlowCookie(res); // single use: removed whether the attempt succeeds or not
  res.headers.set("Cache-Control", "private, no-store");
  return res;
};

/**
 * Google sign-in callback. The authorisation code is useless without the PKCE verifier held in this browser's signed flow cookie, so a
 * code planted by an attacker (login CSRF) or replayed from another browser is rejected. Every failure ends on /signin with a short
 * code and nothing from the provider.
 */
export const GET = handle(async (req: NextRequest, _c, requestId) => {
  await rateLimit(`oauth-callback:${clientKey(req)}`, 30, 600);
  const flow = readFlowCookie(req.cookies.get(OAUTH_COOKIE)?.value);
  if (!flow) return back("/", "expired");
  if (req.nextUrl.searchParams.get("error")) return back("/", "denied");
  const code = req.nextUrl.searchParams.get("insforge_code");
  if (!code) return back("/", "missing_code");
  try {
    const user = await (await getAuthProvider()).finishOAuth(code, flow.v);
    const res = back(flow.n);
    await establishSession(req, res, user.userId, requestId, "google");
    return res;
  } catch (e) {
    return back("/", e instanceof AuthAdapterError ? e.code : "unavailable");
  }
});
