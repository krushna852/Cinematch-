import { describe, expect, it, vi } from "vitest";
import { AuthAdapterError, createInsforgeAuth, normaliseEmail, oauthRedirectUri, safeNextPath, type InsforgeAuthSdk } from "./insforge-auth";

// FAKE SDK: these tests prove the adapter's own logic only. They are NOT tests of InsForge or of real authentication.
const ok = <T,>(data: T) => ({ data, error: null });
function fakeSdk(over: Partial<InsforgeAuthSdk> = {}): InsforgeAuthSdk {
  return {
    signInWithOtp: vi.fn(async () => ok({})),
    verifyOtp: vi.fn(async () => ok({ user: { id: "u1", email: "a@b.co" }, accessToken: "t" })),
    signInWithOAuth: vi.fn(async () => ok({ url: "https://auth.example/authorize?x=1", codeVerifier: "verifier-123" })),
    exchangeOAuthCode: vi.fn(async () => ok({ user: { id: "u2" }, accessToken: "t" })),
    signOut: vi.fn(async () => ok({})),
    ...over,
  };
}
const auth = (sdk = fakeSdk()) => createInsforgeAuth(sdk, "https://cinematch.example");

describe("insforge auth adapter (fake SDK)", () => {
  it("normalises and rejects bad emails before calling the provider", async () => {
    expect(normaliseEmail("  Foo@Example.COM ")).toBe("foo@example.com");
    for (const bad of ["", "a@b", "a b@c.com", "<x>@c.com", "a@@c.com", "x".repeat(300) + "@c.com"]) expect(() => normaliseEmail(bad), bad).toThrow(AuthAdapterError);
    const sdk = fakeSdk();
    await expect(auth(sdk).requestOtp("nope")).rejects.toMatchObject({ code: "invalid_email" });
    expect(sdk.signInWithOtp).not.toHaveBeenCalled();
  });

  it("OTP: requires exactly 6 digits, hides provider detail on failure, returns the user on success", async () => {
    const sdk = fakeSdk();
    await expect(auth(sdk).verifyOtp("a@b.co", "12345")).rejects.toMatchObject({ code: "invalid_code" });
    await expect(auth(sdk).verifyOtp("a@b.co", "12345a")).rejects.toMatchObject({ code: "invalid_code" });
    expect(sdk.verifyOtp).not.toHaveBeenCalled();
    expect(await auth(sdk).verifyOtp("A@B.co", "123456")).toEqual({ userId: "u1", email: "a@b.co" });
    const bad = fakeSdk({ verifyOtp: vi.fn(async () => ({ data: null, error: { message: "internal: attempts=3 for user 77", statusCode: 400 } })) });
    const err = await auth(bad).verifyOtp("a@b.co", "123456").catch((e) => e);
    expect(err).toBeInstanceOf(AuthAdapterError);
    expect(err.message).not.toMatch(/attempts|77/);
  });

  it("OTP request surfaces service outages as a safe message", async () => {
    const down = fakeSdk({ signInWithOtp: vi.fn(async () => ({ data: null, error: { message: "ECONNREFUSED 10.0.0.1:5432", statusCode: 503 } })) });
    const err = await auth(down).requestOtp("a@b.co").catch((e) => e);
    expect(err.code).toBe("provider_error");
    expect(err.message).not.toMatch(/ECONNREFUSED|10\.0/);
  });

  it("Google: always asks for skipBrowserRedirect with our own callback; returns the PKCE verifier; refuses non-https URLs", async () => {
    const sdk = fakeSdk();
    const r = await auth(sdk).startGoogle();
    expect(r.codeVerifier).toBe("verifier-123");
    expect(sdk.signInWithOAuth).toHaveBeenCalledWith("google", { redirectTo: "https://cinematch.example/api/auth/oauth/callback", skipBrowserRedirect: true });
    const http = fakeSdk({ signInWithOAuth: vi.fn(async () => ok({ url: "http://evil.example/x", codeVerifier: "v" })) });
    await expect(auth(http).startGoogle()).rejects.toMatchObject({ code: "provider_error" });
  });

  it("Google: a response missing the URL or the PKCE verifier (both optional in the real SDK types) is refused cleanly", async () => {
    const noUrl = fakeSdk({ signInWithOAuth: vi.fn(async () => ok({ codeVerifier: "v" })) });
    await expect(auth(noUrl).startGoogle()).rejects.toMatchObject({ code: "provider_error" });
    const noVerifier = fakeSdk({ signInWithOAuth: vi.fn(async () => ok({ url: "https://auth.example/a" })) });
    await expect(auth(noVerifier).startGoogle()).rejects.toMatchObject({ code: "missing_verifier" });
    const garbage = fakeSdk({ signInWithOAuth: vi.fn(async () => ok({ url: "not a url", codeVerifier: "v" })) });
    await expect(auth(garbage).startGoogle()).rejects.toMatchObject({ code: "provider_error" });
    const empty = fakeSdk({ signInWithOAuth: vi.fn(async () => ({ data: null, error: null })) });
    await expect(auth(empty).startGoogle()).rejects.toMatchObject({ code: "provider_error" });
  });

  it("OAuth callback needs the stored verifier and a well-formed code", async () => {
    const sdk = fakeSdk();
    await expect(auth(sdk).finishOAuth("abcdefgh12", undefined)).rejects.toMatchObject({ code: "missing_verifier" });
    await expect(auth(sdk).finishOAuth("<script>", "v")).rejects.toMatchObject({ code: "invalid_oauth_code" });
    expect(sdk.exchangeOAuthCode).not.toHaveBeenCalled();
    expect(await auth(sdk).finishOAuth("abcdefgh12", "v")).toEqual({ userId: "u2", email: null });
  });

  it("redirect validation blocks open redirects and insecure origins", () => {
    for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", "/ok\nSet-Cookie: x=1", "", null, undefined]) expect(safeNextPath(bad), String(bad)).toBe("/");
    expect(safeNextPath("/movie/5?x=1")).toBe("/movie/5?x=1");
    expect(() => oauthRedirectUri("http://cinematch.example")).toThrow(AuthAdapterError);
    expect(oauthRedirectUri("http://localhost:3000")).toBe("http://localhost:3000/api/auth/oauth/callback");
  });
});
