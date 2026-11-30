import "server-only";
import type { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { randomToken, sign, unsign } from "@/lib/security/crypto";
import { safeNextPath } from "./insforge-auth";

/**
 * Short-lived, signed, httpOnly cookie that carries the PKCE code verifier across the redirect to the provider and back.
 * It binds the callback to the browser that started the flow: a code obtained by someone else cannot be completed here, because this
 * browser holds a different verifier (or none). It is scoped to the OAuth routes and removed on first use.
 */
export const OAUTH_COOKIE = "cm_oauth";
export const OAUTH_COOKIE_PATH = "/api/auth/oauth";
const FLOW_TTL_SECONDS = 600;

const secure = () => getEnv().APP_ENV === "production";
const nowSeconds = () => Math.floor(Date.now() / 1000);

export interface OAuthFlow {
  /** PKCE code verifier */
  v: string;
  /** same-origin path to return to */
  n: string;
}

export function setFlowCookie(res: NextResponse, flow: OAuthFlow) {
  const payload = Buffer.from(JSON.stringify({ v: flow.v, n: safeNextPath(flow.n), e: nowSeconds() + FLOW_TTL_SECONDS, i: randomToken(8) })).toString("base64url");
  res.cookies.set(OAUTH_COOKIE, sign(getEnv().CSRF_SECRET, payload), {
    httpOnly: true,
    secure: secure(),
    sameSite: "lax", // must accompany the top-level redirect back from the provider
    path: OAUTH_COOKIE_PATH,
    maxAge: FLOW_TTL_SECONDS,
  });
}

export function clearFlowCookie(res: NextResponse) {
  res.cookies.set(OAUTH_COOKIE, "", { httpOnly: true, secure: secure(), sameSite: "lax", path: OAUTH_COOKIE_PATH, maxAge: 0 });
}

/** Returns the flow only if the cookie is untampered, unexpired and well-formed. */
export function readFlowCookie(value: string | undefined): OAuthFlow | null {
  const payload = unsign(getEnv().CSRF_SECRET, value);
  if (!payload) return null;
  try {
    const o = JSON.parse(Buffer.from(payload, "base64url").toString("utf-8")) as { v?: unknown; n?: unknown; e?: unknown };
    if (typeof o.v !== "string" || o.v.length < 8 || o.v.length > 256 || typeof o.n !== "string" || typeof o.e !== "number") return null;
    if (o.e < nowSeconds()) return null;
    return { v: o.v, n: safeNextPath(o.n) };
  } catch {
    return null;
  }
}
