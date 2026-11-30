import { test as base, expect, type BrowserContext, type Locator, type Page } from "@playwright/test";

const WEBKIT_CANCEL_SUFFIX = " due to access control checks.";

/**
 * WebKit reports a same-origin fetch that is CANCELLED because the page navigated away as a page error ending in
 * "due to access control checks." (Chromium and Firefox stay silent). It names no CORS problem: the request never left the origin.
 * Only that exact shape, for this app's own Next prefetch (`?_rsc=`), session and service-worker URLs, is ignored, and only on WebKit.
 * Every other page error, and the same text for any other URL or browser, still fails the test.
 */
export function isWebKitCancelledFetch(message: string, browserName: string, origin: string): boolean {
  if (browserName !== "webkit" || !message.endsWith(WEBKIT_CANCEL_SUFFIX)) return false;
  const marker = `${new URL(origin).host}/`;
  const at = message.indexOf(marker);
  if (at < 0) return false;
  const path = `/${message.slice(at + marker.length, -WEBKIT_CANCEL_SUFFIX.length)}`;
  if (/\s/.test(path)) return false;
  return path === "/api/session" || path === "/sw.js" || /^\/[^?]*\?_rsc=[\w-]+$/.test(path);
}

/** Every test fails on uncaught page errors or console errors (incl. React hydration errors). */
export const test = base.extend({
  page: async ({ page, browserName, baseURL }, use) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => {
      if (!isWebKitCancelledFetch(e.message, browserName, baseURL ?? "http://localhost:3100")) errors.push(`pageerror: ${e.message}`);
    });
    page.on("console", (m) => {
      // 4xx/5xx resource loads are asserted explicitly where intended; everything else must be clean.
      if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`console.error: ${m.text()}`);
    });
    await use(page);
    expect(errors, "runtime/console errors").toEqual([]);
  },
});
export { expect };

/** Navigates and waits for the first-party session bootstrap (guest cookie + CSRF token), which runs after hydration. */
export async function gotoReady(page: Page, url: string) {
  const session = page.waitForResponse((r) => r.url().endsWith("/api/session") && r.ok());
  await page.goto(url);
  await session;
}

/**
 * Waits until React has hydrated THIS element (it attaches `__reactProps$…` to it). Typing into a controlled input earlier is lost when
 * hydration resets it to its server value; WebKit hydrates streamed admin panels noticeably later than Chromium.
 */
export async function hydrated(locator: Locator) {
  await expect.poll(() => locator.evaluate((el) => Object.keys(el).some((k) => k.startsWith("__reactProps$")))).toBe(true);
}

export async function devLogin(page: Page, persona: string) {
  const origin = new URL(page.url() === "about:blank" ? test.info().project.use.baseURL! : page.url()).origin;
  const r = await page.request.post("/api/dev/login", { headers: { origin }, data: { persona } });
  expect(r.status()).toBe(200);
  return r.json();
}

export async function csrfToken(page: Page): Promise<string> {
  return (await (await page.request.get("/api/session")).json()).csrfToken;
}

export async function cookie(context: BrowserContext, name: string) {
  return (await context.cookies()).find((c) => c.name === name);
}

export async function exportData(page: Page) {
  return (await page.request.get("/api/me/export")).json();
}
