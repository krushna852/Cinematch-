import { describe, expect, it } from "vitest";
import { redact, safeNextPath, sign, unsign } from "./crypto";
import { parseEnv } from "@/lib/env";

describe("signed cookies", () => {
  it("round-trips and rejects tampering", () => {
    const s = sign("secret-secret-secret", "11111111-1111-4111-8111-111111111111");
    expect(unsign("secret-secret-secret", s)).toBe("11111111-1111-4111-8111-111111111111");
    expect(unsign("secret-secret-secret", s.replace("1111", "2222"))).toBeNull();
    expect(unsign("another-secret-secret", s)).toBeNull();
    expect(unsign("secret-secret-secret", undefined)).toBeNull();
    expect(unsign("secret-secret-secret", "nodot")).toBeNull();
  });
});

describe("safeNextPath (open-redirect protection)", () => {
  it("accepts same-origin paths only", () => {
    expect(safeNextPath("/movie/1/x?a=1")).toBe("/movie/1/x?a=1");
    for (const bad of ["https://evil.com", "//evil.com", String.raw`/\evil.com`,"javascript:alert(1)", "evil.com", "", null, undefined, "/%0d%0aSet-Cookie:x", "/\u0000"]) {
      expect(safeNextPath(bad as string)).toBe(bad === "/%0d%0aSet-Cookie:x" ? "/%0d%0aSet-Cookie:x" : "/");
    }
  });
});

describe("log redaction", () => {
  it("removes secrets, tokens and emails", () => {
    const out = redact({ email: "a@b.com", note: "contact a@b.com", authorization: "Bearer abc", nested: { token: "t", fine: 1 } }) as Record<string, unknown>;
    expect(JSON.stringify(out)).not.toMatch(/a@b\.com|abc/);
    expect((out.nested as Record<string, unknown>).fine).toBe(1);
  });
});

describe("environment validation", () => {
  const base = { GUEST_COOKIE_SECRET: "x".repeat(20), CSRF_SECRET: "y".repeat(20) };
  it("requires secrets and applies safe defaults", () => {
    expect(() => parseEnv({})).toThrow();
    const e = parseEnv(base);
    expect(e.DATA_MODE).toBe("dev-fixture");
    expect(e.AUTH_PROVIDER).toBe("none");
  });
  it("forbids dev-mock auth and fixture data in production", () => {
    expect(() => parseEnv({ ...base, APP_ENV: "production", AUTH_PROVIDER: "dev-mock", DATA_MODE: "insforge", INSFORGE_BASE_URL: "https://x.insforge.app", INSFORGE_SERVER_KEY: "k" })).toThrow(/dev-mock/);
    expect(() => parseEnv({ ...base, APP_ENV: "production" })).toThrow(/dev-fixture/);
  });
  it("fails closed when a production Node runtime omits APP_ENV", () => {
    expect(() => parseEnv({ ...base, NODE_ENV: "production" })).toThrow(/dev-fixture/);
    const env = parseEnv({ ...base, NODE_ENV: "production", DATA_MODE: "insforge", INSFORGE_BASE_URL: "https://x.insforge.app", INSFORGE_SERVER_KEY: "fake-test-only", APP_ORIGIN: "https://movies.example" });
    expect(env.APP_ENV).toBe("production");
  });
  it("requires HTTPS for production and refuses development mode on public origins in production Node", () => {
    expect(() => parseEnv({ ...base, APP_ENV: "production", DATA_MODE: "insforge", INSFORGE_BASE_URL: "https://x.insforge.app", INSFORGE_SERVER_KEY: "fake-test-only" })).toThrow(/https/);
    expect(() => parseEnv({ ...base, NODE_ENV: "production", APP_ENV: "development", APP_ORIGIN: "https://movies.example" })).toThrow(/Non-production/);
    expect(parseEnv({ ...base, NODE_ENV: "production", APP_ENV: "development", APP_ORIGIN: "http://localhost:3100" }).APP_ENV).toBe("development");
  });
  it("ignores <placeholder> values from .env.example", () => {
    expect(parseEnv({ ...base, INSFORGE_ANON_KEY: "<placeholder>" }).INSFORGE_ANON_KEY).toBeUndefined();
  });
});
