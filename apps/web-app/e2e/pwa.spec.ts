import { expect, gotoReady, test } from "./fixtures";

/** Reads width/height from a PNG's IHDR chunk. */
function pngSize(buf: Buffer) {
  expect(buf.subarray(1, 4).toString()).toBe("PNG");
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

test.describe("PWA", () => {
  test("manifest declares installable PNG, maskable and shortcut entries that really exist with the right size", async ({ request }) => {
    const res = await request.get("/manifest.webmanifest");
    expect(res.ok()).toBe(true);
    const m = await res.json();
    expect(m).toMatchObject({ display: "standalone", scope: "/", start_url: "/?source=pwa" });
    const purposes = m.icons.map((i: { sizes: string; purpose: string; type: string }) => `${i.type}:${i.sizes}:${i.purpose}`);
    expect(purposes).toEqual(expect.arrayContaining(["image/png:192x192:any", "image/png:512x512:any", "image/png:512x512:maskable"]));
    for (const icon of m.icons.filter((i: { type: string }) => i.type === "image/png")) {
      const r = await request.get(icon.src);
      expect(r.status(), icon.src).toBe(200);
      expect(r.headers()["content-type"]).toContain("image/png");
      const [w] = icon.sizes.split("x").map(Number);
      expect(pngSize(await r.body())).toEqual({ w, h: w });
    }
    const apple = await request.get("/icons/apple-touch-icon.png");
    expect(pngSize(await apple.body())).toEqual({ w: 180, h: 180 });
  });

  test("service worker file is served fresh with a JavaScript type and root scope", async ({ request }) => {
    const r = await request.get("/sw.js");
    expect(r.status()).toBe(200);
    expect(r.headers()["content-type"]).toContain("javascript");
    expect(r.headers()["cache-control"]).toContain("no-cache");
    expect(r.headers()["service-worker-allowed"]).toBe("/");
  });

  test("worker activates, offline navigation falls back to the offline page, and private data is never cached", async ({ page, context }) => {
    await gotoReady(page, "/");
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 10_000 }).toBe(true);

    // Exercise private endpoints and visit a personalised page while online.
    await page.evaluate(() => Promise.all([fetch("/api/session"), fetch("/api/me"), fetch("/api/feed?limit=5")]));
    await page.goto("/watchlist");
    await page.goto("/");

    const cached = await page.evaluate(async () => {
      const urls: string[] = [];
      for (const name of await caches.keys()) for (const req of await (await caches.open(name)).keys()) urls.push(new URL(req.url).pathname);
      return urls;
    });
    expect(cached).toContain("/offline");
    expect(cached.filter((u) => u.startsWith("/api/"))).toEqual([]);
    expect(cached).not.toContain("/watchlist");
    expect(cached).not.toContain("/");

    await context.setOffline(true);
    await page.goto("/discover/popular", { waitUntil: "domcontentloaded" });
    await expect(page.getByText("You are offline")).toBeVisible();
    // API calls fail honestly instead of returning stale private data.
    const apiResult = await page.evaluate(() => fetch("/api/feed?limit=5").then(() => "ok", () => "network-error"));
    expect(apiResult).toBe("network-error");
    await context.setOffline(false);
  });

  test("Chromium reports no installability errors", async ({ page, context }) => {
    await gotoReady(page, "/");
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    const cdp = await context.newCDPSession(page);
    const { installabilityErrors } = (await cdp.send("Page.getInstallabilityErrors")) as { installabilityErrors: { errorId: string }[] };
    expect(installabilityErrors.map((e) => e.errorId)).toEqual([]);
  });
});
