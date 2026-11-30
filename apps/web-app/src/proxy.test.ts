// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { proxy } from "./proxy";

const csp = (url: string) => proxy(new NextRequest(url)).headers.get("content-security-policy") ?? "";

describe("proxy CSP", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("production on a real https host keeps upgrade-insecure-requests and no unsafe-eval", () => {
    vi.stubEnv("NODE_ENV", "production");
    const c = csp("https://cinematch.example/");
    expect(c).toContain("upgrade-insecure-requests");
    expect(c).not.toContain("unsafe-eval");
    expect(c).toContain("frame-ancestors 'none'");
    expect(c).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
  });

  it("a production build served over plain-HTTP loopback omits the upgrade (WebKit would otherwise request https://localhost)", () => {
    vi.stubEnv("NODE_ENV", "production");
    for (const u of ["http://localhost:3100/", "http://127.0.0.1:3100/"]) expect(csp(u)).not.toContain("upgrade-insecure-requests");
  });

  it("a plain-HTTP non-loopback host still gets the upgrade, and every other directive is unchanged", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(csp("http://cinematch.example/")).toContain("upgrade-insecure-requests");
    expect(csp("http://localhost:3100/")).toContain("object-src 'none'");
  });

  it("uses a fresh nonce per request", () => {
    const n = (u: string) => /nonce-([^']+)/.exec(csp(u))![1];
    expect(n("https://a.example/")).not.toBe(n("https://a.example/"));
  });
});
