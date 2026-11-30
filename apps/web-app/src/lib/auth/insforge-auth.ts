/**
 * InsForge auth provider ADAPTER (typed against the DOCUMENTED @insforge/sdk surface from the insforge skill docs:
 * signInWithOtp / verifyOtp / signInWithOAuth({skipBrowserRedirect}) / exchangeOAuthCode / signOut).
 *
 * STATUS: DOCUMENTED + TYPE-VERIFIED OFFLINE (session 4: signatures and request/response schemas compared with the published
 * @insforge/sdk 1.5.2 type definitions and @insforge/shared-schemas 1.2.1 source, read from the npm tarball; the package is not
 * installed in this project). It has been exercised with a FAKE SDK in unit tests. It has NOT been run against a real InsForge
 * project (BLOCKED: no authenticated read-only access, no isolated dev project).
 * IMPORTANT for callers: the SDK keeps session tokens inside the client instance. Create a fresh client for each auth request;
 * never share one across users.
 * Do not describe real authentication as working until the integration test in "Remaining Work" passes on a dev project.
 */

export type SdkResult<T> = { data: T | null; error: { message: string; statusCode?: number } | null };

/** The minimal structural type of the SDK calls we use (so tests can fake it and nothing else leaks in). */
export interface InsforgeAuthSdk {
  signInWithOtp(args: { email: string }): Promise<SdkResult<unknown>>;
  verifyOtp(args: { email: string; otp: string; name?: string }): Promise<SdkResult<{ user: { id: string; email?: string }; accessToken: string }>>;
  // In @insforge/sdk 1.5.2 `url` and `codeVerifier` are OPTIONAL in the response type; the adapter must check both.
  signInWithOAuth(provider: "google", opts: { redirectTo: string; skipBrowserRedirect: true }): Promise<SdkResult<{ url?: string; codeVerifier?: string }>>;
  exchangeOAuthCode(code: string, codeVerifier?: string): Promise<SdkResult<{ user: { id: string; email?: string }; accessToken: string }>>;
  signOut(): Promise<SdkResult<unknown>>;
}

export class AuthAdapterError extends Error {
  constructor(
    readonly code: "invalid_email" | "invalid_code" | "provider_error" | "bad_redirect" | "missing_verifier" | "invalid_oauth_code",
    message: string,
  ) {
    super(message);
  }
}

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$/;

export function normaliseEmail(raw: string): string {
  const e = raw.trim().toLowerCase();
  if (e.length > 254 || !EMAIL_RE.test(e)) throw new AuthAdapterError("invalid_email", "Enter a valid email address.");
  return e;
}

/** Only same-origin relative paths are allowed as post-login destinations (open-redirect protection). */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\") || /[\u0000-\u001f]/.test(next)) return "/";
  try {
    const u = new URL(next, "http://placeholder.invalid");
    return u.origin === "http://placeholder.invalid" ? u.pathname + u.search : "/";
  } catch {
    return "/";
  }
}

/** The OAuth redirectTo we hand to InsForge must be exactly our own callback; it must also be in the project's allowedRedirectUrls. */
export function oauthRedirectUri(appOrigin: string): string {
  const u = new URL("/api/auth/oauth/callback", appOrigin);
  if (u.protocol !== "https:" && u.hostname !== "localhost" && u.hostname !== "127.0.0.1") throw new AuthAdapterError("bad_redirect", "OAuth redirect must be https outside localhost.");
  return u.toString();
}

export function createInsforgeAuth(sdk: InsforgeAuthSdk, appOrigin: string) {
  const fail = (e: { message: string; statusCode?: number }, code: AuthAdapterError["code"]) => new AuthAdapterError(code, e.statusCode && e.statusCode >= 500 ? "The sign-in service is unavailable. Try again shortly." : e.message);
  return {
    /** The SDK response is generic whether or not the email exists, so this never reveals account existence. */
    async requestOtp(rawEmail: string): Promise<void> {
      const email = normaliseEmail(rawEmail);
      const { error } = await sdk.signInWithOtp({ email });
      if (error) throw fail(error, "provider_error");
    },
    async verifyOtp(rawEmail: string, code: string) {
      const email = normaliseEmail(rawEmail);
      if (!/^\d{6}$/.test(code)) throw new AuthAdapterError("invalid_code", "Enter the 6-digit code.");
      const { data, error } = await sdk.verifyOtp({ email, otp: code });
      if (error || !data) throw new AuthAdapterError("invalid_code", "Invalid or expired code. Request a new one."); // do not echo provider detail
      return { userId: data.user.id, email: data.user.email ?? email };
    },
    async startGoogle() {
      const { data, error } = await sdk.signInWithOAuth("google", { redirectTo: oauthRedirectUri(appOrigin), skipBrowserRedirect: true });
      if (error) throw fail(error, "provider_error");
      if (!data?.url) throw new AuthAdapterError("provider_error", "The sign-in service did not return an authorization URL.");
      // Without the PKCE verifier the callback could never complete, so refuse now instead of after a wasted redirect.
      if (!data.codeVerifier) throw new AuthAdapterError("missing_verifier", "The sign-in service did not return a PKCE verifier.");
      let url: URL;
      try {
        url = new URL(data.url);
      } catch {
        throw new AuthAdapterError("provider_error", "The sign-in service returned an invalid authorization URL.");
      }
      if (url.protocol !== "https:") throw new AuthAdapterError("provider_error", "Provider returned a non-https authorization URL.");
      return { url: url.toString(), codeVerifier: data.codeVerifier };
    },
    async finishOAuth(code: string, codeVerifier: string | undefined) {
      if (!codeVerifier) throw new AuthAdapterError("missing_verifier", "Sign-in session expired. Start again.");
      if (!/^[\w.-]{8,256}$/.test(code)) throw new AuthAdapterError("invalid_oauth_code", "Invalid sign-in response.");
      const { data, error } = await sdk.exchangeOAuthCode(code, codeVerifier);
      if (error || !data) throw new AuthAdapterError("invalid_oauth_code", "Sign-in could not be completed. Start again.");
      return { userId: data.user.id, email: data.user.email ?? null };
    },
    async signOut() {
      await sdk.signOut();
    },
  };
}
export type InsforgeAuth = ReturnType<typeof createInsforgeAuth>;
