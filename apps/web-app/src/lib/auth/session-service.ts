import "server-only";
import type { NextRequest, NextResponse } from "next/server";
import { ApiError } from "@/lib/http/api";
import { GUEST_COOKIE, readGuestId, SESSION_COOKIE, SESSION_TTL_SECONDS, setSessionCookie } from "@/lib/security/identity";
import { randomToken, sha256Hex } from "@/lib/security/crypto";
import { getRepo } from "@/lib/store/backend";
import { AuthAdapterError } from "./insforge-auth";
import { AuthUnavailableError } from "./provider";

export { SESSION_TTL_SECONDS };

/**
 * Turns a verified provider identity into OUR session: a fresh random id (only its SHA-256 is stored), the previous session id revoked
 * (session-fixation defence), and the guest's history merged into the account. The provider's own tokens are never kept.
 */
export async function establishSession(req: NextRequest, res: NextResponse, userId: string, requestId: string, method: "otp" | "google") {
  const repo = getRepo();
  const presented = req.cookies.get(SESSION_COOKIE)?.value;
  if (presented) await repo.sessionRevoke(sha256Hex(presented), false);

  const sid = randomToken();
  await repo.sessionCreate(sha256Hex(sid), userId, SESSION_TTL_SECONDS);

  const guestId = readGuestId(req.cookies.get(GUEST_COOKIE)?.value);
  let merge: Awaited<ReturnType<typeof repo.mergeGuest>> | null = null;
  if (guestId) {
    try {
      merge = await repo.mergeGuest(`g:${guestId}`, `u:${userId}`);
    } catch {
      // The account is valid and signed in; the guest data simply stays where it is. Recorded so it can be investigated.
      await repo.audit(`u:${userId}`, "auth.guest_merge_failed", { type: "user", id: userId }, { method }, requestId);
    }
  }
  await repo.audit(`u:${userId}`, "auth.login", { type: "user", id: userId }, { method, merged: merge ? !merge.alreadyMerged : false }, requestId);
  setSessionCookie(res, sid);
  return { merge };
}

/** Replaces the caller's session id with a new one (same user, fresh lifetime). The old id stops working immediately. */
export async function rotateSession(req: NextRequest, res: NextResponse, userId: string, requestId: string) {
  const repo = getRepo();
  const old = req.cookies.get(SESSION_COOKIE)?.value;
  const sid = randomToken();
  await repo.sessionCreate(sha256Hex(sid), userId, SESSION_TTL_SECONDS);
  if (old) await repo.sessionRevoke(sha256Hex(old), false);
  await repo.audit(`u:${userId}`, "auth.session_refresh", { type: "user", id: userId }, undefined, requestId);
  setSessionCookie(res, sid);
}

/** Maps provider-layer failures to the uniform API error shape (messages are already free of provider detail). */
export function toApiError(e: unknown): unknown {
  if (e instanceof AuthUnavailableError) return new ApiError(503, "auth_unavailable", e.message);
  if (e instanceof AuthAdapterError) {
    switch (e.code) {
      case "invalid_email":
        return new ApiError(400, "invalid_email", e.message);
      case "invalid_code":
        return new ApiError(401, "invalid_code", e.message);
      case "provider_error":
        return new ApiError(503, "auth_unavailable", e.message);
      default:
        return new ApiError(400, e.code, e.message);
    }
  }
  return e;
}
