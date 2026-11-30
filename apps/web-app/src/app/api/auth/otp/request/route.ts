import { clientKey, handle, json, parseBody, rateLimit, writeContext } from "@/lib/http/api";
import { otpRequestBody } from "@/lib/http/schemas";
import { normaliseEmail } from "@/lib/auth/insforge-auth";
import { getAuthProvider } from "@/lib/auth/provider";
import { toApiError } from "@/lib/auth/session-service";
import { sha256Hex } from "@/lib/security/crypto";

/**
 * Step 1 of email sign-in: asks the provider to email a one-time code.
 * Guards (in this order): same origin, subject-bound CSRF token, per-visitor limit, per-IP limit, strict email validation, per-email limit.
 * The answer is the same whether or not the address has an account, so this endpoint cannot be used to discover accounts.
 */
export const POST = handle(async (req, _c, requestId) => {
  const w = await writeContext(req, requestId, { bucket: "otp-request", limit: 10 });
  await rateLimit(`otp-ip:${clientKey(req)}`, 20, 600);
  const { email } = await parseBody(req, otpRequestBody);
  try {
    const normalised = normaliseEmail(email);
    await rateLimit(`otp-email:${sha256Hex(normalised).slice(0, 24)}`, 3, 600); // protects the mailbox owner from code floods
    const provider = await getAuthProvider();
    await provider.requestOtp(normalised);
  } catch (e) {
    throw toApiError(e);
  }
  return w.finish(json({ ok: true, message: "If the address can sign in, a 6-digit code is on its way. It expires in 5 minutes." }));
});
