import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { clientKey, handle, rateLimit } from "@/lib/http/api";
import { safeNextPath } from "@/lib/auth/insforge-auth";
import { setFlowCookie } from "@/lib/auth/oauth-flow";
import { AuthUnavailableError, getAuthProvider } from "@/lib/auth/provider";

/**
 * Starts Google sign-in (PKCE). A plain GET because it is a link; it changes no server state except a short-lived signed cookie that
 * ties the callback to this browser. Failures redirect back to the sign-in page without provider detail.
 */
export const GET = handle(async (req) => {
  await rateLimit(`oauth-start:${clientKey(req)}`, 20, 600);
  const next = safeNextPath(req.nextUrl.searchParams.get("next"));
  try {
    const { url, codeVerifier } = await (await getAuthProvider()).startGoogle();
    const res = NextResponse.redirect(url, 302);
    setFlowCookie(res, { v: codeVerifier, n: next });
    res.headers.set("Cache-Control", "private, no-store");
    return res;
  } catch (e) {
    // A link click must end on a page, not on raw JSON. The reason is a short code; nothing from the provider is shown.
    const code = e instanceof AuthUnavailableError ? "unavailable" : "start_failed";
    const res = NextResponse.redirect(new URL(`/signin?error=${code}`, getEnv().APP_ORIGIN), 303);
    res.headers.set("Cache-Control", "private, no-store");
    return res;
  }
});
