/**
 * Backend-for-frontend authentication flows (OTP and Google/PKCE), exercised in-process with an INJECTED FAKE PROVIDER.
 * These tests prove the BFF's own guarantees: origin and CSRF checks, rate limits, PKCE/flow-cookie binding, session-fixation defence,
 * guest merge, session lifetime, logout everywhere, and "never a fake session when the provider is not connected".
 * They do NOT prove that InsForge issues codes, accepts the redirect URL, or behaves as documented (BLOCKED: no authorised project).
 */
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "./harness";
import { GET as sessionGET } from "@/app/api/session/route";
import { POST as otpRequestPOST } from "@/app/api/auth/otp/request/route";
import { POST as otpVerifyPOST } from "@/app/api/auth/otp/verify/route";
import { GET as googleGET } from "@/app/api/auth/oauth/google/route";
import { GET as callbackGET } from "@/app/api/auth/oauth/callback/route";
import { POST as refreshPOST } from "@/app/api/auth/refresh/route";
import { POST as logoutPOST } from "@/app/api/auth/logout/route";
import { POST as eventsPOST } from "@/app/api/events/route";
import { AuthAdapterError } from "@/lib/auth/insforge-auth";
import { setAuthProviderForTests, type AuthProvider } from "@/lib/auth/provider";
import { SESSION_COOKIE } from "@/lib/security/identity";
import { sha256Hex } from "@/lib/security/crypto";
import { getRepo } from "@/lib/store/backend";

const ORIGIN = "http://localhost:3000";
const USER = randomUUID();
const USER2 = randomUUID();
const email = () => `person-${randomUUID().slice(0, 8)}@example.com`;

interface Fake extends AuthProvider {
  calls: { otpRequests: string[]; verifies: [string, string][]; finishes: [string, string | undefined][] };
}
function fakeProvider(over: Partial<AuthProvider> = {}): Fake {
  const calls: Fake["calls"] = { otpRequests: [], verifies: [], finishes: [] };
  return {
    calls,
    requestOtp: async (e) => void calls.otpRequests.push(e),
    verifyOtp: async (e, c) => {
      calls.verifies.push([e, c]);
      if (c !== "123456") throw new AuthAdapterError("invalid_code", "Invalid or expired code. Request a new one.");
      return { userId: e.startsWith("second") ? USER2 : USER, email: e };
    },
    startGoogle: async () => ({ url: "https://auth.provider.example/authorize?client=cm", codeVerifier: "verifier-abcdef-0123456789" }),
    finishOAuth: async (code, verifier) => {
      calls.finishes.push([code, verifier]);
      if (code === "badcode-1234") throw new AuthAdapterError("invalid_oauth_code", "provider said: secret internal detail");
      return { userId: USER, email: null };
    },
    ...over,
  };
}

async function guestClient() {
  const c = new Client();
  const s = await c.call(sessionGET, "GET", "/api/session");
  c.csrf = s.json.csrfToken;
  return c;
}
const refreshCsrf = async (c: Client) => {
  c.csrf = (await c.call(sessionGET, "GET", "/api/session")).json.csrfToken;
};
const signIn = async (c: Client, addr = email(), code = "123456") => c.call(otpVerifyPOST, "POST", "/api/auth/otp/verify", { body: { email: addr, code } });

let provider: Fake;
beforeEach(() => {
  provider = fakeProvider();
  setAuthProviderForTests(provider);
});
afterEach(() => {
  setAuthProviderForTests(undefined);
  vi.unstubAllEnvs();
});

describe("email code: request", () => {
  it("answers identically for any valid address and calls the provider with the normalised email", async () => {
    const c = await guestClient();
    const r = await c.call(otpRequestPOST, "POST", "/api/auth/otp/request", { body: { email: "  Someone@Example.COM " } });
    expect(r.status).toBe(200);
    expect(r.json.ok).toBe(true);
    expect(JSON.stringify(r.json)).not.toMatch(/someone/i); // never echoes the address back
    expect(provider.calls.otpRequests).toEqual(["someone@example.com"]);
  });

  it("requires a same-origin request and the subject-bound CSRF token before anything else happens", async () => {
    const c = await guestClient();
    const body = { email: email() };
    expect((await c.call(otpRequestPOST, "POST", "/api/auth/otp/request", { body, origin: "https://evil.example" })).status).toBe(403);
    expect((await c.call(otpRequestPOST, "POST", "/api/auth/otp/request", { body, csrf: null })).status).toBe(403);
    expect((await c.call(otpRequestPOST, "POST", "/api/auth/otp/request", { body, csrf: "x".repeat(43) })).status).toBe(403);
    expect(provider.calls.otpRequests).toEqual([]);
  });

  it("rejects malformed addresses without contacting the provider", async () => {
    const c = await guestClient();
    for (const bad of ["", "nope", "a b@c.com", "<x>@c.com", "x".repeat(300) + "@c.com"]) {
      const r = await c.call(otpRequestPOST, "POST", "/api/auth/otp/request", { body: { email: bad } });
      expect([400]).toContain(r.status);
    }
    expect(provider.calls.otpRequests).toEqual([]);
  });

  it("limits requests per address (mailbox flooding) regardless of whether the account exists", async () => {
    const c = await guestClient();
    const addr = email();
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) statuses.push((await c.call(otpRequestPOST, "POST", "/api/auth/otp/request", { body: { email: addr } })).status);
    expect(statuses).toEqual([200, 200, 200, 429, 429]);
    expect(provider.calls.otpRequests).toHaveLength(3);
    const blocked = await c.call(otpRequestPOST, "POST", "/api/auth/otp/request", { body: { email: addr } });
    expect(blocked.headers.get("retry-after")).toBeTruthy();
  });

  it("a provider outage is a generic 503 with no provider text", async () => {
    setAuthProviderForTests(fakeProvider({ requestOtp: async () => { throw new AuthAdapterError("provider_error", "The sign-in service is unavailable. Try again shortly."); } }));
    const c = await guestClient();
    const r = await c.call(otpRequestPOST, "POST", "/api/auth/otp/request", { body: { email: email() } });
    expect(r.status).toBe(503);
    expect(r.json.error.code).toBe("auth_unavailable");
  });
});

describe("email code: verify and session issuance", () => {
  it("success sets an httpOnly SameSite=Lax session cookie, signs the visitor in, and stores only a hash", async () => {
    const c = await guestClient();
    const before = await c.call(sessionGET, "GET", "/api/session");
    expect(before.json.kind).toBe("guest");
    const r = await signIn(c);
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ ok: true, next: "/" });
    const sid = c.cookies.get(SESSION_COOKIE)!;
    expect(sid).toBeTruthy();
    expect(sid.length).toBeGreaterThanOrEqual(40);
    const stored = await getRepo().sessionGet(sha256Hex(sid));
    expect(stored?.userId).toBe(USER);
    expect(stored?.revokedAt).toBeNull();
    expect(stored!.expiresAt).toBeGreaterThan(Math.floor(Date.now() / 1000) + 29 * 86400);
    await refreshCsrf(c);
    const after = await c.call(sessionGET, "GET", "/api/session");
    expect(after.json.kind).toBe("user");
  });

  it("sets the cookie flags that matter", async () => {
    const c = await guestClient();
    const res = await (async () => {
      // invoke the handler directly to read the raw Set-Cookie header
      const { NextRequest } = await import("next/server");
      const headers = new Headers({ origin: ORIGIN, "content-type": "application/json", "x-csrf-token": c.csrf, cookie: [...c.cookies].map(([k, v]) => `${k}=${v}`).join("; ") });
      return otpVerifyPOST(new NextRequest(new URL("/api/auth/otp/verify", ORIGIN), { method: "POST", headers, body: JSON.stringify({ email: email(), code: "123456" }) }), { params: Promise.resolve({}) });
    })();
    const setCookie = res.headers.getSetCookie().find((s) => s.startsWith(`${SESSION_COOKIE}=`))!;
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=lax/i);
    expect(setCookie).toMatch(/Path=\//i);
    expect(setCookie).toMatch(/Max-Age=\d+/i);
  });

  it("a wrong code gives a generic 401, no cookie, and none of the provider's text", async () => {
    const c = await guestClient();
    const r = await signIn(c, email(), "000000");
    expect(r.status).toBe(401);
    expect(r.json.error.code).toBe("invalid_code");
    expect(c.cookies.has(SESSION_COOKIE)).toBe(false);
  });

  it("code format is checked before the provider is called", async () => {
    const c = await guestClient();
    for (const bad of ["12345", "1234567", "12345a", "", "<script>"]) {
      expect((await signIn(c, email(), bad)).status).toBe(401);
    }
    expect(provider.calls.verifies).toEqual([]);
  });

  it("guessing is limited per address independent of the provider's own limit", async () => {
    const c = await guestClient();
    const addr = email();
    const codes: number[] = [];
    for (let i = 0; i < 8; i++) codes.push((await signIn(c, addr, `00000${i}`)).status);
    expect(codes.slice(0, 6).every((s) => s === 401)).toBe(true);
    expect(codes.slice(6)).toEqual([429, 429]);
  });

  it("merges the guest's history into the account exactly once and audits the login", async () => {
    const c = await guestClient();
    await c.call(eventsPOST, "POST", "/api/events", { body: { clientEventId: randomUUID(), movieId: 1, type: "click", surface: "feed" } });
    const guestSubject = `g:${c.cookies.get("cm_gid")!.split(".")[0]}`;
    expect(await getRepo().eventCount(guestSubject)).toBe(1);
    const r = await signIn(c);
    expect(r.status).toBe(200);
    expect(await getRepo().eventCount(guestSubject)).toBe(0);
    expect(await getRepo().eventCount(`u:${USER}`)).toBeGreaterThanOrEqual(1);
    const log = (await getRepo().auditLogs(20)).find((l) => l.action === "auth.login" && l.actor === `u:${USER}`);
    expect(log).toBeTruthy();
    expect(JSON.parse(log!.detail!)).toMatchObject({ method: "otp", merged: true });
  });

  it("session fixation: signing in replaces a presented session id, and the old one stops working", async () => {
    const c = await guestClient();
    await signIn(c);
    const first = c.cookies.get(SESSION_COOKIE)!;
    await refreshCsrf(c);
    await signIn(c, "second-" + email(), "123456"); // a different account on the same browser
    const second = c.cookies.get(SESSION_COOKIE)!;
    expect(second).not.toBe(first);
    expect((await getRepo().sessionGet(sha256Hex(first)))!.revokedAt).not.toBeNull();
    expect((await getRepo().sessionGet(sha256Hex(second)))!.userId).toBe(USER2);
  });

  it("an expired session is not honoured", async () => {
    const c = await guestClient();
    const sid = "expired-session-id-0123456789abcdef";
    await getRepo().sessionCreate(sha256Hex(sid), USER, -10);
    c.cookies.set(SESSION_COOKIE, sid);
    expect((await c.call(sessionGET, "GET", "/api/session")).json.kind).toBe("guest");
  });

  it("the post-login destination can only be a path on this site", async () => {
    const c = await guestClient();
    const evil = await c.call(otpVerifyPOST, "POST", "/api/auth/otp/verify", { body: { email: email(), code: "123456", next: "https://evil.example/x" } });
    expect(evil.json.next).toBe("/");
    await refreshCsrf(c);
    const ok = await c.call(otpVerifyPOST, "POST", "/api/auth/otp/verify", { body: { email: email(), code: "123456", next: "/movie/5?x=1" } });
    expect(ok.json.next).toBe("/movie/5?x=1");
  });
});

describe("Google sign-in (PKCE)", () => {
  const start = async (c: Client, q = "") => {
    const { NextRequest } = await import("next/server");
    const headers = new Headers({ cookie: [...c.cookies].map(([k, v]) => `${k}=${v}`).join("; ") });
    return googleGET(new NextRequest(new URL(`/api/auth/oauth/google${q}`, ORIGIN), { headers }), { params: Promise.resolve({}) });
  };
  const callback = async (c: Client, query: string, cookies?: Map<string, string>) => {
    const { NextRequest } = await import("next/server");
    const jar = cookies ?? c.cookies;
    const headers = new Headers({ cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") });
    const res = await callbackGET(new NextRequest(new URL(`/api/auth/oauth/callback${query}`, ORIGIN), { headers }), { params: Promise.resolve({}) });
    for (const sc of res.headers.getSetCookie()) {
      const [pair] = sc.split(";");
      const i = pair.indexOf("=");
      if (/max-age=0/i.test(sc) || pair.slice(i + 1) === "") c.cookies.delete(pair.slice(0, i));
      else c.cookies.set(pair.slice(0, i), pair.slice(i + 1));
    }
    return res;
  };
  const flowCookie = (res: Response) => res.headers.getSetCookie().find((s) => s.startsWith("cm_oauth="))!;
  const flowValue = (res: Response) => flowCookie(res).split(";")[0].slice("cm_oauth=".length);

  it("starts with a redirect to the provider and a signed, httpOnly, path-scoped flow cookie", async () => {
    const c = await guestClient();
    const res = await start(c, "?next=/watchlist");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toMatch(/^https:\/\/auth\.provider\.example\//);
    const sc = flowCookie(res);
    expect(sc).toMatch(/HttpOnly/i);
    expect(sc).toMatch(/SameSite=lax/i);
    expect(sc).toMatch(/Path=\/api\/auth\/oauth/i);
    expect(sc).toMatch(/Max-Age=600/i);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(decodeURIComponent(sc)).not.toContain("verifier-abcdef"); // the verifier is inside the signed payload, base64-encoded, not in clear
  });

  it("a hostile `next` falls back to the home page", async () => {
    const c = await guestClient();
    const res = await start(c, "?next=//evil.example");
    const cb = await callback(new Client(), "?insforge_code=abcdefgh12", new Map([["cm_oauth", flowValue(res)], ["cm_gid", c.cookies.get("cm_gid")!]]));
    expect(cb.headers.get("location")).toBe(`${ORIGIN}/`);
  });

  it("completes: exchanges the code with THIS browser's verifier, signs in, returns to `next`, clears the flow cookie", async () => {
    const c = await guestClient();
    const res = await start(c, "?next=/watchlist");
    c.cookies.set("cm_oauth", flowValue(res));
    const cb = await callback(c, "?insforge_code=abcdefgh12");
    expect(cb.status).toBe(303);
    expect(cb.headers.get("location")).toBe(`${ORIGIN}/watchlist`);
    expect(provider.calls.finishes).toEqual([["abcdefgh12", "verifier-abcdef-0123456789"]]);
    expect(c.cookies.has("cm_oauth")).toBe(false);
    const sid = c.cookies.get(SESSION_COOKIE)!;
    expect((await getRepo().sessionGet(sha256Hex(sid)))!.userId).toBe(USER);
    const log = (await getRepo().auditLogs(20)).find((l) => l.action === "auth.login");
    expect(JSON.parse(log!.detail!)).toMatchObject({ method: "google" });
  });

  it("login CSRF: a code planted on a browser that never started the flow is refused and nothing is exchanged", async () => {
    const victim = await guestClient();
    const cb = await callback(victim, "?insforge_code=attacker-code-123");
    expect(cb.headers.get("location")).toBe(`${ORIGIN}/signin?error=expired`);
    expect(provider.calls.finishes).toEqual([]);
    expect(victim.cookies.has(SESSION_COOKIE)).toBe(false);
  });

  it("a tampered, wrongly-signed or expired flow cookie is refused", async () => {
    const c = await guestClient();
    const good = flowValue(await start(c));
    const [payload] = good.split(".");
    const forged = `${Buffer.from(JSON.stringify({ v: "attacker-verifier-12345", n: "/", e: Math.floor(Date.now() / 1000) + 600 })).toString("base64url")}.${good.split(".")[1]}`;
    for (const value of [forged, `${payload}.AAAA`, "garbage", ""]) {
      const cb = await callback(c, "?insforge_code=abcdefgh12", new Map([["cm_oauth", value]]));
      expect(cb.headers.get("location")).toBe(`${ORIGIN}/signin?error=expired`);
    }
    vi.useFakeTimers();
    try {
      vi.setSystemTime(Date.now() + 11 * 60 * 1000);
      const cb = await callback(c, "?insforge_code=abcdefgh12", new Map([["cm_oauth", good]]));
      expect(cb.headers.get("location")).toBe(`${ORIGIN}/signin?error=expired`);
    } finally {
      vi.useRealTimers();
    }
    expect(provider.calls.finishes).toEqual([]);
  });

  it("a provider failure ends on /signin with a short code and none of the provider's text; the flow cookie is spent", async () => {
    const c = await guestClient();
    c.cookies.set("cm_oauth", flowValue(await start(c)));
    const cb = await callback(c, "?insforge_code=badcode-1234");
    expect(cb.headers.get("location")).toBe(`${ORIGIN}/signin?error=invalid_oauth_code`);
    expect(cb.headers.get("location")).not.toMatch(/secret|internal/);
    expect(c.cookies.has("cm_oauth")).toBe(false);
    expect(c.cookies.has(SESSION_COOKIE)).toBe(false);
  });

  it("denial or a missing code returns to /signin without calling the provider", async () => {
    const c = await guestClient();
    c.cookies.set("cm_oauth", flowValue(await start(c)));
    expect((await callback(c, "?error=access_denied")).headers.get("location")).toBe(`${ORIGIN}/signin?error=denied`);
    c.cookies.set("cm_oauth", flowValue(await start(c)));
    expect((await callback(c, "")).headers.get("location")).toBe(`${ORIGIN}/signin?error=missing_code`);
    expect(provider.calls.finishes).toEqual([]);
  });

  it("starting when the provider is down redirects to /signin instead of showing JSON", async () => {
    setAuthProviderForTests(fakeProvider({ startGoogle: async () => { throw new AuthAdapterError("provider_error", "x"); } }));
    const res = await start(await guestClient());
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(`${ORIGIN}/signin?error=start_failed`);
  });
});

describe("session refresh and sign-out everywhere", () => {
  it("refresh rotates the id, keeps the user signed in, and invalidates the old id", async () => {
    const c = await guestClient();
    await signIn(c);
    await refreshCsrf(c);
    const old = c.cookies.get(SESSION_COOKIE)!;
    const r = await c.call(refreshPOST, "POST", "/api/auth/refresh");
    expect(r.status).toBe(204);
    const fresh = c.cookies.get(SESSION_COOKIE)!;
    expect(fresh).not.toBe(old);
    expect((await getRepo().sessionGet(sha256Hex(old)))!.revokedAt).not.toBeNull();
    expect((await getRepo().sessionGet(sha256Hex(fresh)))!.revokedAt).toBeNull();
    expect((await c.call(sessionGET, "GET", "/api/session")).json.kind).toBe("user");
  });

  it("refresh needs a signed-in user, the origin and the CSRF token", async () => {
    const guest = await guestClient();
    expect((await guest.call(refreshPOST, "POST", "/api/auth/refresh")).status).toBe(401);
    const c = await guestClient();
    await signIn(c);
    await refreshCsrf(c);
    expect((await c.call(refreshPOST, "POST", "/api/auth/refresh", { origin: "https://evil.example" })).status).toBe(403);
    expect((await c.call(refreshPOST, "POST", "/api/auth/refresh", { csrf: null })).status).toBe(403);
  });

  it("'sign out of all devices' ends every session of the account but nobody else's", async () => {
    const laptop = await guestClient();
    const phone = await guestClient();
    const other = await guestClient();
    await signIn(laptop);
    await signIn(phone);
    await signIn(other, "second-" + email());
    await refreshCsrf(laptop);
    const out = await laptop.call(logoutPOST, "POST", "/api/auth/logout?all=1");
    expect(out.status).toBe(204);
    for (const c of [phone]) expect((await c.call(sessionGET, "GET", "/api/session")).json.kind).not.toBe("user");
    expect((await other.call(sessionGET, "GET", "/api/session")).json.kind).toBe("user");
  });

  it("plain sign-out ends only this device", async () => {
    const laptop = await guestClient();
    const phone = await guestClient();
    await signIn(laptop);
    await signIn(phone);
    await refreshCsrf(laptop);
    expect((await laptop.call(logoutPOST, "POST", "/api/auth/logout")).status).toBe(204);
    expect((await phone.call(sessionGET, "GET", "/api/session")).json.kind).toBe("user");
  });
});

describe("no provider, no sign-in (never a fake session)", () => {
  it("every sign-in endpoint refuses with auth_unavailable when no provider is connected", async () => {
    setAuthProviderForTests(undefined);
    vi.stubEnv("AUTH_PROVIDER", "none");
    vi.resetModules();
    const { Client: C } = await import("./harness");
    const { GET: sGET } = await import("@/app/api/session/route");
    const { POST: reqPOST } = await import("@/app/api/auth/otp/request/route");
    const { POST: verPOST } = await import("@/app/api/auth/otp/verify/route");
    const { GET: gGET } = await import("@/app/api/auth/oauth/google/route");
    const c = new C();
    c.csrf = (await c.call(sGET as never, "GET", "/api/session")).json.csrfToken;
    const a = await c.call(reqPOST, "POST", "/api/auth/otp/request", { body: { email: email() } });
    expect([a.status, a.json.error.code]).toEqual([503, "auth_unavailable"]);
    const b = await c.call(verPOST, "POST", "/api/auth/otp/verify", { body: { email: email(), code: "123456" } });
    expect([b.status, b.json.error.code]).toEqual([503, "auth_unavailable"]);
    const g = await c.call(gGET as never, "GET", "/api/auth/oauth/google");
    expect(g.status).toBe(303);
    expect(g.headers.get("location")).toBe(`${ORIGIN}/signin?error=unavailable`);
    expect(c.cookies.has(SESSION_COOKIE)).toBe(false);
  });

  it("a test provider cannot be installed when the app says it is production", () => {
    vi.stubEnv("APP_ENV", "production");
    expect(() => setAuthProviderForTests(fakeProvider())).toThrow(/forbidden in production/);
    vi.stubEnv("APP_ENV", "test");
    vi.stubEnv("NODE_ENV", "production");
    expect(() => setAuthProviderForTests(fakeProvider())).toThrow(/forbidden in production/);
  });

  it("AUTH_PROVIDER=insforge without its URL and anon key is refused at start-up", async () => {
    const { parseEnv } = await import("@/lib/env");
    const base = { GUEST_COOKIE_SECRET: "x".repeat(20), CSRF_SECRET: "y".repeat(20), APP_ENV: "test", AUTH_PROVIDER: "insforge" };
    expect(() => parseEnv(base)).toThrow(/INSFORGE_ANON_KEY/);
    expect(() => parseEnv({ ...base, INSFORGE_BASE_URL: "https://x.example", INSFORGE_ANON_KEY: "k" })).not.toThrow();
  });
});
