import { expect, gotoReady, test } from "./fixtures";

test.describe("cinema UI", () => {
  test.use({ serviceWorkers: "block" });

  test("showcase rotates, stops outside the viewport, and exposes only visible titles", async ({ page }) => {
    await page.clock.install();
    await gotoReady(page, "/");
    const deck = page.getByTestId("movie-showcase");
    const current = deck.locator('a[aria-current="true"]');
    const posterLinks = deck.getByRole("link", { name: /^Movie details:/ });
    await expect(posterLinks).toHaveCount(3);
    const first = await current.getAttribute("href");

    await deck.scrollIntoViewIfNeeded();
    await expect(deck.locator(".carousel-progress > span")).toBeAttached();
    await page.clock.runFor(6550);
    await expect(current).not.toHaveAttribute("href", first!);

    await deck.getByRole("button", { name: "Pause showcase rotation" }).click();
    const paused = await current.getAttribute("href");
    await page.clock.runFor(6550);
    await expect(current).toHaveAttribute("href", paused!);
    await deck.getByRole("button", { name: "Next showcase film" }).click();
    await expect(current).not.toHaveAttribute("href", paused!);

    await deck.getByRole("button", { name: "Play showcase rotation" }).click();
    await page.evaluate(() => {
      (document.activeElement as HTMLElement | null)?.blur();
      window.scrollTo(0, document.documentElement.scrollHeight);
    });
    await page.mouse.move(2, 2);
    await expect(deck.locator(".carousel-progress > span")).toHaveCount(0);
    const offscreen = await current.getAttribute("href");
    await page.clock.runFor(6550);
    await expect(current).toHaveAttribute("href", offscreen!);

    await deck.scrollIntoViewIfNeeded();
    await current.focus();
    await expect(deck.locator(".carousel-progress > span")).toHaveCount(0);
    await page.clock.runFor(6550);
    await expect(current).toHaveAttribute("href", offscreen!);
  });

  test("reduced motion, mobile swipe and card links work together", async ({ page, context, browserName }) => {
    test.skip(browserName !== "chromium", "Uses Chromium touch input via CDP.");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 390, height: 820 });
    await gotoReady(page, "/");
    const deck = page.getByTestId("movie-showcase");
    await deck.scrollIntoViewIfNeeded();
    const current = deck.locator('a[aria-current="true"]');
    const first = await current.getAttribute("href");
    await expect(deck.getByRole("button", { name: /rotation/ })).toHaveCount(0);

    const bounds = (await current.boundingBox())!;
    const x = Math.floor(bounds.x + bounds.width / 2);
    const y = Math.floor(bounds.y + bounds.height / 2);
    const cdp = await context.newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x - 90, y }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(current).not.toHaveAttribute("href", first!);
    const destination = await current.getAttribute("href");
    await current.click();
    await expect(page).toHaveURL(new RegExp(destination + "$"));
  });

  test("the install action uses a captured browser prompt and confirms the install event", async ({ page }) => {
    await gotoReady(page, "/");
    await page.evaluate(() => {
      const event = new Event("beforeinstallprompt", { cancelable: true });
      Object.defineProperty(event, "prompt", { value: () => {
        window.dispatchEvent(new Event("appinstalled"));
        return Promise.resolve({ outcome: "accepted" });
      } });
      window.dispatchEvent(event);
    });
    await page.getByRole("banner").getByRole("button", { name: "Download Web App Now" }).click();
    await expect(page.getByText("App installed", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Download Web App Now" })).toHaveCount(0);
  });

  test("installation instructions work when a browser prompt is unavailable", async ({ page }) => {
    await page.addInitScript(() => window.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    }, { capture: true }));
    await gotoReady(page, "/");
    const trigger = page.getByRole("banner").getByRole("button", { name: "Download Web App Now" });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Install CineMatch AI" });
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible();
    await expect(trigger).toBeFocused();
  });

  test("entrance runs once per tab session", async ({ page }) => {
    await page.clock.install();
    await gotoReady(page, "/");
    await page.clock.runFor(50);
    await expect(page.locator(".cinema-entrance")).toBeAttached();
    await page.clock.runFor(1150);
    await expect(page.locator(".cinema-entrance")).toHaveCount(0);
    await gotoReady(page, "/");
    await page.clock.runFor(100);
    await expect(page.locator(".cinema-entrance")).toHaveCount(0);
  });

  test("card saves and removals use the real local watchlist", async ({ page }) => {
    await gotoReady(page, "/discover/popular");
    const card = page.getByTestId("movie-card").first();
    const title = (await card.getByRole("heading", { level: 3 }).textContent())!;
    await card.getByRole("button", { name: `Save ${title} to watchlist` }).click();
    await expect(card.getByRole("button", { name: `Remove ${title} from watchlist` })).toHaveAttribute("aria-pressed", "true");
    await page.goto("/watchlist");
    await expect(page.getByRole("heading", { level: 3, name: title })).toBeVisible();
    await page.getByRole("button", { name: `Remove ${title} from watchlist` }).click();
    await expect(page.getByRole("heading", { name: "Nothing saved yet" })).toBeVisible();
  });
});
