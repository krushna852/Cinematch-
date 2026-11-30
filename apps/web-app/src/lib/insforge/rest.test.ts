import { describe, expect, it } from "vitest";
import { createRestAuth, createRestRpcClient, pkceChallenge, type FetchLike } from "./rest";

type Call = { url: string; method: string; headers: Record<string, string>; body?: string };
function stub(status: number, body: unknown, calls: Call[] = []): FetchLike {
  return async (url, init) => {
    calls.push({ url, method: init.method, headers: init.headers, body: init.body });
    return { status, text: async () => (body === undefined ? "" : typeof body === "string" ? body : JSON.stringify(body)) };
  };
}
const BASE = "https://abc.ap-southeast.insforge.app";

describe("REST RPC client", () => {
  it("POSTs named arguments to the documented endpoint with the bearer key, no redirect following", async () => {
    const calls: Call[] = [];
    const c = createRestRpcClient({ baseUrl: BASE, key: "k-secret", fetchImpl: stub(200, { ok: 1 }, calls) });
    const r = await c.database.rpc("cm_get_rating", { p_subject: "g:1", p_ml: 5 });
    expect(r).toEqual({ data: { ok: 1 }, error: null });
    expect(calls[0]).toMatchObject({ url: `${BASE}/api/database/rpc/cm_get_rating`, method: "POST" });
    expect(calls[0]!.headers.Authorization).toBe("Bearer k-secret");
    expect(JSON.parse(calls[0]!.body!)).toEqual({ p_subject: "g:1", p_ml: 5 });
  });

  it("returns scalar and empty bodies faithfully", async () => {
    expect((await createRestRpcClient({ baseUrl: BASE, key: "k", fetchImpl: stub(200, "true") }).database.rpc("cm_x")).data).toBe(true);
    expect((await createRestRpcClient({ baseUrl: BASE, key: "k", fetchImpl: stub(204, undefined) }).database.rpc("cm_x")).data).toBeNull();
  });

  it("turns a non-2xx answer into { error } and keeps status and message for the repository to classify", async () => {
    const r = await createRestRpcClient({ baseUrl: BASE, key: "k", fetchImpl: stub(400, { message: "movie_not_found" }) }).database.rpc("cm_set_rating");
    expect(r.data).toBeNull();
    expect(r.error).toEqual({ message: "movie_not_found", statusCode: 400 });
  });

  it("throws (never returns) on transport failure, without echoing any response text", async () => {
    const c = createRestRpcClient({ baseUrl: BASE, key: "k", fetchImpl: async () => { throw new TypeError("fetch failed: secret-host"); } });
    await expect(c.database.rpc("cm_x")).rejects.toThrow(/^TypeError$/);
  });

  it("aborts after the timeout", async () => {
    const c = createRestRpcClient({
      baseUrl: BASE, key: "k", timeoutMs: 20,
      fetchImpl: (_u, init) => new Promise((_res, rej) => init.signal.addEventListener("abort", () => rej(Object.assign(new Error("aborted"), { name: "AbortError" })))),
    });
    await expect(c.database.rpc("cm_x")).rejects.toThrow(/AbortError/);
  });

  it("only calls cm_* functions and refuses plain-http bases outside localhost", async () => {
    const calls: Call[] = [];
    const c = createRestRpcClient({ baseUrl: BASE, key: "k", fetchImpl: stub(200, {}, calls) });
    expect((await c.database.rpc("../auth/users")).error).toBeTruthy();
    expect((await c.database.rpc("drop_table")).error).toBeTruthy();
    expect(calls).toHaveLength(0);
    await expect(createRestRpcClient({ baseUrl: "http://evil.example", key: "k", fetchImpl: stub(200, {}) }).database.rpc("cm_x")).rejects.toThrow();
  });
});

describe("REST auth client", () => {
  const session = { user: { id: "u1", email: "a@b.co" }, accessToken: "tok", refreshToken: "refresh-never-kept" };

  it("sends the OTP request and verifies with method=otp and client_type=server", async () => {
    const calls: Call[] = [];
    const a = createRestAuth({ baseUrl: BASE, key: "anon", fetchImpl: stub(202, { message: "sent" }, calls) });
    expect((await a.signInWithOtp({ email: "a@b.co" })).error).toBeNull();
    expect(calls[0]).toMatchObject({ url: `${BASE}/api/auth/email/send-otp`, method: "POST" });
    const v = createRestAuth({ baseUrl: BASE, key: "anon", fetchImpl: stub(200, session, calls) });
    const r = await v.verifyOtp({ email: "a@b.co", otp: "123456" });
    expect(r.data?.user.id).toBe("u1");
    expect(calls[1]!.url).toBe(`${BASE}/api/auth/sessions?client_type=server`);
    expect(JSON.parse(calls[1]!.body!)).toEqual({ method: "otp", email: "a@b.co", otp: "123456" });
  });

  it("rejects a 200 without a usable session and maps a 401 to an error", async () => {
    expect((await createRestAuth({ baseUrl: BASE, key: "a", fetchImpl: stub(200, { hello: 1 }) }).verifyOtp({ email: "a@b.co", otp: "123456" })).error?.statusCode).toBe(502);
    expect((await createRestAuth({ baseUrl: BASE, key: "a", fetchImpl: stub(401, { message: "bad" }) }).verifyOtp({ email: "a@b.co", otp: "123456" })).error?.statusCode).toBe(401);
  });

  it("starts Google with a locally generated PKCE pair: the challenge sent matches the verifier returned", async () => {
    const calls: Call[] = [];
    const a = createRestAuth({ baseUrl: BASE, key: "anon", fetchImpl: stub(200, { authUrl: "https://accounts.google.com/o/oauth2/v2/auth?x=1" }, calls) });
    const r = await a.signInWithOAuth("google", { redirectTo: "https://app.example/api/auth/oauth/callback", skipBrowserRedirect: true });
    const u = new URL(calls[0]!.url);
    expect(u.pathname).toBe("/api/auth/oauth/google");
    expect(u.searchParams.get("redirect_uri")).toBe("https://app.example/api/auth/oauth/callback");
    expect(r.data?.codeVerifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(u.searchParams.get("code_challenge")).toBe(pkceChallenge(r.data!.codeVerifier!));
    expect(r.data?.url).toContain("accounts.google.com");
  });

  it("matches the RFC 7636 appendix B PKCE test vector", () => {
    expect(pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });

  it("exchanges the code with code_verifier and never returns the refresh token", async () => {
    const calls: Call[] = [];
    const a = createRestAuth({ baseUrl: BASE, key: "anon", fetchImpl: stub(200, session, calls) });
    const r = await a.exchangeOAuthCode("code12345", "verifier-value");
    expect(JSON.parse(calls[0]!.body!)).toEqual({ code: "code12345", code_verifier: "verifier-value" });
    expect(calls[0]!.url).toBe(`${BASE}/api/auth/oauth/exchange?client_type=server`);
    expect(JSON.stringify(r)).not.toContain("refresh-never-kept");
    expect(r.data).toEqual({ user: { id: "u1", email: "a@b.co" }, accessToken: "tok" });
  });

  it("reports a transport failure as a 503-style error object without throwing", async () => {
    const r = await createRestAuth({ baseUrl: BASE, key: "a", fetchImpl: async () => { throw new Error("boom"); } }).signInWithOtp({ email: "a@b.co" });
    expect(r.error).toEqual({ message: "request failed", statusCode: 503 });
  });
});
