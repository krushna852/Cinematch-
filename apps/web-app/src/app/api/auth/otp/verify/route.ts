import { clientKey, handle, json, parseBody, rateLimit, writeContext } from "@/lib/http/api";
import { otpVerifyBody } from "@/lib/http/schemas";
import { AuthAdapterError, normaliseEmail, safeNextPath } from "@/lib/auth/insforge-auth";
import { getAuthProvider } from "@/lib/auth/provider";
import { establishSession, toApiError } from "@/lib/auth/session-service";
import { sha256Hex } from "@/lib/security/crypto";

/**
 * Step 2 of email sign-in. On success: a fresh session id replaces any presented one, the guest's history is merged into the account,
 * and the new session cookie is set. The provider also limits wrong guesses per code; the limits here are an independent second layer.
 */
export const POST = handle(async (req, _c, requestId) => {
  const w = await writeContext(req, requestId, { bucket: "otp-verify", limit: 20 });
  await rateLimit(`otp-verify-ip:${clientKey(req)}`, 40, 600);
  const { email, code, next } = await parseBody(req, otpVerifyBody);
  let userId: string;
  try {
    const normalised = normaliseEmail(email);
    // Checked here as well as in the adapter, so no provider can be handed a malformed code.
    if (!/^\d{6}$/.test(code)) throw new AuthAdapterError("invalid_code", "Enter the 6-digit code.");
    await rateLimit(`otp-verify-email:${sha256Hex(normalised).slice(0, 24)}`, 6, 600);
    const provider = await getAuthProvider();
    userId = (await provider.verifyOtp(normalised, code)).userId;
  } catch (e) {
    throw toApiError(e);
  }
  const res = json({ ok: true, next: safeNextPath(next) });
  await establishSession(req, res, userId, requestId, "otp");
  return w.finish(res);
});
