import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/** The mock auth route must not exist unless explicitly enabled for local development. */
async function callDevLogin(env: Record<string, string>) {
  vi.resetModules();
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  const { POST } = await import("@/app/api/dev/login/route");
  const req = new NextRequest("http://localhost:3000/api/dev/login", {
    method: "POST",
    headers: { origin: "http://localhost:3000", "content-type": "application/json" },
    body: JSON.stringify({ persona: "super_admin" }),
  });
  return POST(req, { params: Promise.resolve({}) });
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("developer mock authentication is unavailable outside local development", () => {
  it("404 when AUTH_PROVIDER is not dev-mock", async () => {
    const res = await callDevLogin({ AUTH_PROVIDER: "none" });
    expect(res.status).toBe(404);
  });

  it("refuses to boot the env in production with dev-mock or fixture data (so the route can never be reached)", async () => {
    await expect(callDevLogin({ APP_ENV: "production", AUTH_PROVIDER: "dev-mock" })).resolves.toMatchObject({ status: 500 });
    await expect(callDevLogin({ APP_ENV: "production", AUTH_PROVIDER: "none" })).resolves.toMatchObject({ status: 500 }); // fixture mode refused too
  });

  it("works only in the explicit dev configuration", async () => {
    const res = await callDevLogin({ APP_ENV: "test", AUTH_PROVIDER: "dev-mock" });
    expect(res.status).toBe(200);
  });
});

describe("error responses expose no internals", () => {
  it("a thrown error becomes a generic 500 with a request id and no stack or message", async () => {
    const { handle } = await import("@/lib/http/api");
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const h = handle(async () => {
      throw new Error(String.raw`SELECT * FROM secrets at D:\CineMatch AI\apps\web-app\src\x.ts:1`);
    });
    const res = await h(new NextRequest("http://localhost:3000/api/x"), { params: Promise.resolve({}) });
    const body = await res.text();
    expect(res.status).toBe(500);
    expect(body).toContain("internal_error");
    expect(body).not.toMatch(/SELECT|secrets|D:\|\.ts/);
    expect(JSON.parse(body).error.requestId).toMatch(/[0-9a-f-]{36}/);
    spy.mockRestore();
  });
});
