import { cookie, csrfToken, exportData, expect, gotoReady, test } from "./fixtures";

const titles = (page: import("@playwright/test").Page) => page.locator("[data-testid=feed-grid] h3").allTextContents();

test.describe("guest identity and personalization", () => {
  test("creates an httpOnly signed guest cookie that persists across reloads", async ({ page, context, request, browserName }) => {
    await gotoReady(page, "/");
    const c = await cookie(context, "cm_gid");
    expect(c, "guest cookie").toBeDefined();
    expect(c!.httpOnly).toBe(true);
    // Playwright's WebKit cookie jar reports Lax cookies as "None", so the policy is asserted on the raw Set-Cookie header in every browser.
    expect((await request.get("/api/session")).headers()["set-cookie"]).toMatch(/SameSite=lax/i);
    if (browserName !== "webkit") expect(c!.sameSite).toBe("Lax");
    expect(c!.value).toMatch(/^[0-9a-f-]{36}\.[\w-]+$/);
    expect(await page.evaluate(() => document.cookie)).not.toContain("cm_gid"); // invisible to scripts
    await page.reload();
    expect((await cookie(context, "cm_gid"))!.value).toBe(c!.value);
  });

  test("a movie click is recorded and the feed becomes personalised with reasons", async ({ page }) => {
    await gotoReady(page, "/feed");
    await expect(page.getByTestId("feed-mode")).toContainText("Popular picks");
    await expect(page.locator("[data-testid=feed-grid] .movie-card-reason").first()).toHaveText("Popular picks");

    await gotoReady(page, "/");
    const card = page.getByTestId("movie-card").nth(8).getByRole("link");
    const clicked = (await page.getByTestId("movie-card").nth(8).getByRole("heading", { level: 3 }).textContent())!;
    await card.click();
    await expect(page).toHaveURL(/\/movie\//);
    await page.waitForTimeout(800); // allow the keepalive click + detail_view events to land

    const data = await exportData(page);
    const types = data.events.map((e: { event_type: string }) => e.event_type);
    expect(types).toContain("click");
    expect(types).toContain("detail_view");

    // Like it, then the feed adapts: it excludes the clicked film and explains picks.
    await page.getByRole("button", { name: "Like" }).click();
    await expect(page.getByTestId("action-status")).toContainText("Liked");
    await gotoReady(page, "/feed");
    await expect(page.getByTestId("feed-mode")).toContainText("Personalised");
    expect(await titles(page)).not.toContain(clicked);
    await expect(page.locator("[data-testid=feed-grid] .movie-card-reason", { hasText: /Because you liked/ }).first()).toBeVisible();
  });

  test("Not interested hides the card in place with Undo; other cards never move", async ({ page }) => {
    await gotoReady(page, "/feed");
    const before = await titles(page);
    expect(before.length).toBeGreaterThanOrEqual(12);
    await page.getByRole("button", { name: `Not interested in ${before[2]}` }).click();
    await expect(page.getByText("Hidden from your feed")).toBeVisible();
    // stable layout: titles at every other index are unchanged and in the same order
    const after = await titles(page);
    expect(after).toEqual(before.filter((_, i) => i !== 2));

    // new picks, if any, wait behind a pill and are appended only on request
    await page.waitForTimeout(500);
    expect(await titles(page)).toEqual(after);
    const pill = page.getByTestId("new-picks");
    if (await pill.isVisible()) {
      await pill.click();
      const grown = await titles(page);
      expect(grown.slice(0, after.length)).toEqual(after);
      expect(grown.length).toBeGreaterThan(after.length);
    }

    // persisted: reload no longer shows the hidden title
    await gotoReady(page, "/feed");
    expect(await titles(page)).not.toContain(before[2]);
  });

  test("Undo restores the title after reload", async ({ page }) => {
    await gotoReady(page, "/feed");
    const first = (await titles(page))[0];
    await page.getByRole("button", { name: `Not interested in ${first}` }).click();
    // Simulate a slow DELETE: the UI must not claim Undo succeeded before the server confirms it.
    await page.route("**/api/feedback/*", async (route) => {
      if (route.request().method() === "DELETE") await new Promise((r) => setTimeout(r, 1200));
      await route.continue();
    });
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText("Hidden from your feed")).toBeVisible();
    await expect(page.getByText("Hidden from your feed")).toHaveCount(0);
    await page.unroute("**/api/feedback/*");
    await gotoReady(page, "/feed");
    expect(await titles(page)).toContain(first);
  });

  test("an immediate Undo wins even when the hide request is slow (no request-ordering race)", async ({ page }) => {
    await gotoReady(page, "/feed");
    const first = (await titles(page))[0];
    // Hold back only the hide (PUT) so that an impatient Undo (DELETE) could reach the server first.
    await page.route("**/api/feedback/*", async (route) => {
      if (route.request().method() === "PUT") await new Promise((r) => setTimeout(r, 1500));
      await route.continue();
    });
    await page.getByRole("button", { name: `Not interested in ${first}` }).click();
    await page.getByRole("button", { name: "Undo" }).click();
    await page.waitForTimeout(3500); // both requests have settled
    await page.unroute("**/api/feedback/*");
    await gotoReady(page, "/feed");
    expect(await titles(page)).toContain(first);
  });

  test("events require CSRF + origin, and duplicate ids are idempotent", async ({ page }) => {
    await gotoReady(page, "/");
    const body = { clientEventId: crypto.randomUUID(), movieId: 1, type: "click", surface: "e2e" };
    const origin = new URL(page.url()).origin;
    expect((await page.request.post("/api/events", { headers: { origin }, data: body })).status()).toBe(403);
    const token = await csrfToken(page);
    expect((await page.request.post("/api/events", { headers: { origin: "https://evil.example", "x-csrf-token": token }, data: body })).status()).toBe(403);
    const ok = await page.request.post("/api/events", { headers: { origin, "x-csrf-token": token }, data: body });
    expect(ok.status()).toBe(202);
    const dup = await page.request.post("/api/events", { headers: { origin, "x-csrf-token": token }, data: body });
    expect((await dup.json()).duplicate).toBe(true);
  });
});
