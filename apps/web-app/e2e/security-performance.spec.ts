import fs from "node:fs";
import path from "node:path";
import { cookie, expect, gotoReady, test } from "./fixtures";

const OUT = path.resolve(import.meta.dirname, "../test-results");

test.describe("HTTP security", () => {
  test("security headers and a per-request nonce CSP are present on HTML", async ({ request }) => {
    const a = await request.get("/");
    const b = await request.get("/");
    const h = a.headers();
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["permissions-policy"]).toContain("camera=()");
    expect(h["strict-transport-security"]).toContain("max-age=");
    expect(h["x-powered-by"]).toBeUndefined();
    const csp = h["content-security-policy"];
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("img-src 'self' data: blob: https://upload.wikimedia.org");
    expect(csp).not.toContain("tmdb.org"); // TMDB licensing gate: no TMDB host may be allowed while it is closed
    const nonce = (c: string) => /'nonce-([^']+)'/.exec(c)![1];
    expect(nonce(csp)).not.toBe(nonce(b.headers()["content-security-policy"])); // unique per request
  });

  test("every script on the page carries the nonce (no inline script without it) and the page runs under CSP", async ({ page }) => {
    const violations: string[] = [];
    page.on("console", (m) => /Content Security Policy|violates the following/.test(m.text()) && violations.push(m.text()));
    await gotoReady(page, "/");
    const bad = await page.evaluate(() => [...document.scripts].filter((s) => !s.src && !(s.nonce || s.getAttribute("nonce"))).map((s) => s.textContent?.slice(0, 40)));
    expect(bad).toEqual([]);
    expect(violations).toEqual([]);
  });

  test("API responses carry the right cache policy: private data no-store, public catalogue cacheable", async ({ request }) => {
    expect((await request.get("/api/feed")).headers()["cache-control"]).toContain("no-store");
    expect((await request.get("/api/session")).headers()["cache-control"]).toContain("no-store");
    expect((await request.get("/api/search?q=heat")).headers()["cache-control"]).toContain("s-maxage");
    expect((await request.get("/api/movies/1")).headers()["cache-control"]).toContain("s-maxage");
  });

  test("cookie attributes: httpOnly, SameSite=Lax, path /, long-lived guest cookie", async ({ page, context }) => {
    await gotoReady(page, "/");
    const c = (await cookie(context, "cm_gid"))!;
    expect(c).toMatchObject({ httpOnly: true, sameSite: "Lax", path: "/" });
    expect(c.expires - Date.now() / 1000).toBeGreaterThan(300 * 86400);
    expect(c.expires - Date.now() / 1000).toBeLessThanOrEqual(400 * 86400 + 60);
  });

  test("errors never expose internals: bad input, missing routes, oversized bodies", async ({ page }) => {
    await gotoReady(page, "/");
    const origin = new URL(page.url()).origin;
    const token = (await (await page.request.get("/api/session")).json()).csrfToken;
    const bad = await page.request.post("/api/events", { headers: { origin, "x-csrf-token": token, "content-type": "application/json" }, data: "{not json" });
    expect(bad.status()).toBe(400);
    const big = await page.request.post("/api/events", { headers: { origin, "x-csrf-token": token, "content-type": "application/json" }, data: JSON.stringify({ pad: "x".repeat(40_000) }) });
    expect(big.status()).toBe(413);
    for (const r of [bad, big, await page.request.get("/api/movies/abc"), await page.request.get("/api/nope")]) {
      const t = await r.text();
      expect(t).not.toMatch(/node_modules|\.ts:\d+|at \w+ \(|SELECT |sqlite|D:\\|stack/i);
    }
    expect((await page.request.get("/api/nope")).status()).toBe(404);
    expect((await page.request.get("/_next/../.env.local")).status()).toBeGreaterThanOrEqual(400);
  });

  test("a SQL-injection-shaped query is treated as plain text", async ({ request }) => {
    const r = await request.get("/api/search?q=" + encodeURIComponent("'; DROP TABLE user_events; --"));
    expect(r.status()).toBe(200);
    expect((await r.json()).total).toBe(0);
    expect((await request.get("/api/search?genres=" + encodeURIComponent("Drama' OR 1=1 --"))).status()).toBe(200);
  });

  test("rate limiting returns 429 with Retry-After under a burst", async ({ page }) => {
    await gotoReady(page, "/");
    let limited: { status: number; retry: string | undefined } | null = null;
    for (let i = 0; i < 280 && !limited; i++) {
      const r = await page.request.get("/api/search/suggest?q=toy");
      if (r.status() === 429) limited = { status: 429, retry: r.headers()["retry-after"] };
    }
    expect(limited).not.toBeNull();
    expect(Number(limited!.retry)).toBeGreaterThan(0);
  });
});

test.describe("performance and bundle", () => {
  test("client JavaScript budget and request counts on the home page", async ({ page }) => {
    const js: { url: string; bytes: number }[] = [];
    page.on("response", async (r) => {
      if (r.url().includes("/_next/static/") && r.url().endsWith(".js")) js.push({ url: r.url().split("/").pop()!, bytes: Number((await r.allHeaders())["content-length"] ?? 0) });
    });
    await gotoReady(page, "/");
    await page.waitForLoadState("networkidle");
    const nav = await page.evaluate(() => {
      const e = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
      const res = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
      return { ttfb: Math.round(e.responseStart), dcl: Math.round(e.domContentLoadedEventEnd), load: Math.round(e.loadEventEnd), requests: res.length, jsTransfer: res.filter((r) => r.name.endsWith(".js")).reduce((s, r) => s + r.transferSize, 0), htmlBytes: e.transferSize };
    });
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, "perf-home.json"), JSON.stringify({ ...nav, jsFiles: js.length }, null, 2));
    expect(nav.jsTransfer, "gzipped JS transferred for / (budget 170 kB)").toBeLessThan(170_000);
    expect(nav.ttfb).toBeLessThan(1500);
  });

  test("search and suggest respond quickly over the full 9,742-title catalogue", async ({ request }) => {
    const times: number[] = [];
    for (const q of ["a", "the", "star wars", "matrx", "toy", "zzz"]) {
      const t0 = Date.now();
      const r = await request.get(`/api/search?q=${encodeURIComponent(q)}&limit=48`);
      times.push(Date.now() - t0);
      expect(r.ok()).toBe(true);
    }
    fs.writeFileSync(path.join(OUT, "perf-search.json"), JSON.stringify({ ms: times }));
    expect(Math.max(...times)).toBeLessThan(400);
  });

  test("feed ranking over the full catalogue is fast for a warm profile", async ({ page }) => {
    await gotoReady(page, "/");
    const origin = new URL(page.url()).origin;
    const token = (await (await page.request.get("/api/session")).json()).csrfToken;
    for (const id of [1, 2, 3, 6, 10]) {
      await page.request.post("/api/events", { headers: { origin, "x-csrf-token": token }, data: { clientEventId: crypto.randomUUID(), movieId: id, type: "like", surface: "perf" } });
    }
    const times: number[] = [];
    for (let i = 0; i < 12; i++) {
      const t0 = Date.now();
      expect((await page.request.get("/api/feed?limit=20")).ok()).toBe(true);
      times.push(Date.now() - t0);
    }
    times.sort((a, b) => a - b);
    fs.writeFileSync(path.join(OUT, "perf-feed.json"), JSON.stringify({ p50: times[6], p95: times[11], all: times }));
    expect(times[6]).toBeLessThan(300);
  });
});
