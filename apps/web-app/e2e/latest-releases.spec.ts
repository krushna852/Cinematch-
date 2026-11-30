import { expect, gotoReady, test } from "./fixtures";

// Playwright page.route cannot intercept requests handled by a service worker.
// Disable SW only in this mocked-network spec; PWA tests remain unaffected.
test.use({ serviceWorkers: "block" });

const feed = {
  status: "available", source: "Wikidata", updatedAt: "2026-11-26T00:00:00Z",
  items: [
    { id: "Q777001", title: "TEST: Recent film A", releaseDate: "2026-11-25", sourceUrl: "https://www.wikidata.org/wiki/Q777001" },
    { id: "Q777002", title: "TEST: Recent film B", releaseDate: "2026-11-24", sourceUrl: "https://www.wikidata.org/wiki/Q777002" },
    { id: "Q777003", title: "TEST: Recent film C", releaseDate: "2026-11-23", sourceUrl: "https://www.wikidata.org/wiki/Q777003" },
  ],
};

// The hero leads with featured MovieLens films that carry artwork and falls back to this Wikidata feed when none does
// (component tests pin both paths). These browser tests therefore check behaviour that must hold for either source.
test.describe("recent releases and controlled hero autoplay (synthetic E2E fixtures only)", () => {
  test.beforeEach(async ({ page }) => {
    await page.route("**/api/latest", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(feed) }));
  });

  test("the verified recent-film feed has its own rail and never borrows MovieLens ratings", async ({ page }) => {
    await gotoReady(page, "/");
    const rail = page.getByTestId("recent-releases");
    await expect(rail).toContainText("TEST: Recent film B");
    await expect(rail.getByRole("link", { name: /TEST: Recent film A/ })).toHaveAttribute("href", "/latest/Q777001");
    await expect(rail).not.toContainText("MovieLens average");
    // Source labelling in the hero is honest whichever source leads it.
    const hero = page.getByTestId("hero");
    const heading = hero.getByRole("heading", { level: 1 });
    await expect(heading).toBeVisible();
    if ((await heading.textContent())?.startsWith("TEST:")) {
      await expect(hero).toContainText("Wikidata");
      await expect(hero).not.toContainText("MovieLens average");
    } else {
      await expect(hero).toContainText("MovieLens average");
      await expect(hero).not.toContainText("Wikidata");
    }
  });

  test("auto-advances after ~6.5s and offers meaningful pause/resume controls", async ({ page }) => {
    await gotoReady(page, "/");
    const title = page.getByTestId("hero").getByRole("heading", { level: 1 });
    const first = (await title.textContent())!;
    await expect(page.getByRole("button", { name: "Pause automatic slides" })).toBeVisible();
    await expect(title).not.toHaveText(first, { timeout: 9200 });
    await page.getByRole("button", { name: "Pause automatic slides" }).click();
    const paused = await title.textContent();
    await page.waitForTimeout(6800);
    expect(await title.textContent()).toBe(paused);
    await page.getByRole("button", { name: "Play automatic slides" }).click();
    await expect(page.getByRole("button", { name: "Pause automatic slides" })).toBeVisible();
  });

  test("screen readers hear slide changes only after manual navigation", async ({ page }) => {
    await gotoReady(page, "/");
    const status = page.getByTestId("hero").getByRole("status");
    await expect(page.getByTestId("hero").getByRole("heading", { level: 1 })).toBeVisible();
    await expect(status).toHaveText("");
    await page.getByRole("button", { name: "Next featured film" }).click();
    await expect(status).toHaveText(/^Showing 2 of \d+: .+/);
  });

  test("a month-only Wikidata date is shown as a month, never as a made-up day", async ({ page }) => {
    const monthOnly = { ...feed, items: [{ ...feed.items[0], releaseDate: "2026-11-01", datePrecision: "month" }, ...feed.items.slice(1)] };
    await page.route("**/api/latest", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(monthOnly) }));
    await gotoReady(page, "/");
    const card = page.getByTestId("recent-film-card").first();
    await expect(card).toContainText("TEST: Recent film A");
    await expect(card).toContainText("Nov 2026");
    await expect(card).not.toContainText("1 Nov 2026");
  });

  test("reduced-motion visitors start paused; manual navigation remains accessible", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await gotoReady(page, "/");
    const title = page.getByTestId("hero").getByRole("heading", { level: 1 });
    const first = (await title.textContent())!;
    await expect(page.getByRole("button", { name: "Play automatic slides" })).toBeVisible();
    await page.waitForTimeout(7200);
    await expect(title).toHaveText(first); // nothing moved by itself
    await page.getByRole("button", { name: "Next featured film" }).click();
    await expect(title).not.toHaveText(first);
  });
});
