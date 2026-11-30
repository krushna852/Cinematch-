import { exportData, expect, gotoReady, test } from "./fixtures";

test.describe("watchlist", () => {
  test("add, persist across reload and navigation, remove", async ({ page }) => {
    await gotoReady(page, "/watchlist");
    await expect(page.getByRole("heading", { name: "Nothing saved yet" })).toBeVisible();

    await gotoReady(page, "/movie/1/toy-story-1995");
    await page.getByRole("button", { name: "Add to watchlist" }).click();
    await expect(page.getByTestId("action-status")).toHaveText("Saved to watchlist");
    await expect(page.getByRole("button", { name: "In watchlist" })).toHaveAttribute("aria-pressed", "true");

    await gotoReady(page, "/watchlist");
    await expect(page.getByTestId("movie-grid")).toContainText("Toy Story");
    await page.reload();
    await expect(page.getByTestId("movie-grid")).toContainText("Toy Story");

    // state is restored on the detail page too
    await gotoReady(page, "/movie/1/toy-story-1995");
    await expect(page.getByRole("button", { name: "In watchlist" })).toBeVisible();
    await page.getByRole("button", { name: "In watchlist" }).click();
    await expect(page.getByTestId("action-status")).toHaveText("Removed from watchlist");
    await gotoReady(page, "/watchlist");
    await expect(page.getByRole("heading", { name: "Nothing saved yet" })).toBeVisible();
  });

  test("sessions are isolated: another visitor never sees my list", async ({ page, browser }) => {
    await gotoReady(page, "/movie/2/jumanji-1995");
    await page.getByRole("button", { name: "Add to watchlist" }).click();
    await expect(page.getByTestId("action-status")).toHaveText("Saved to watchlist");

    const other = await browser.newContext({ baseURL: test.info().project.use.baseURL });
    const p2 = await other.newPage();
    await gotoReady(p2, "/watchlist");
    await expect(p2.getByRole("heading", { name: "Nothing saved yet" })).toBeVisible();
    expect((await (await p2.request.get("/api/watchlist")).json()).items).toHaveLength(0);
    await other.close();
  });

  test("rating and watched state persist", async ({ page }) => {
    await gotoReady(page, "/movie/6/heat-1995");
    await page.getByRole("radio", { name: "4 stars" }).click();
    await expect(page.getByTestId("action-status")).toHaveText("Rated 4/5");
    await page.getByRole("button", { name: "Mark watched" }).click();
    await expect(page.getByTestId("action-status")).toHaveText("Marked as watched");
    await gotoReady(page, "/movie/6/heat-1995");
    await expect(page.getByRole("radio", { name: "4 stars" })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByRole("button", { name: "Watched" })).toHaveAttribute("aria-pressed", "true");
    await gotoReady(page, "/history");
    await expect(page.getByRole("main")).toContainText("Heat");
    await expect(page.getByRole("main")).toContainText("4/5");
  });
});

test.describe("privacy", () => {
  test("export contains only my data; clearing removes mine and leaves others untouched", async ({ page, browser }) => {
    await gotoReady(page, "/movie/3/grumpier-old-men-1995");
    await page.getByRole("button", { name: "Add to watchlist" }).click();
    await expect(page.getByTestId("action-status")).toHaveText("Saved to watchlist");

    const other = await browser.newContext({ baseURL: test.info().project.use.baseURL });
    const p2 = await other.newPage();
    await gotoReady(p2, "/movie/4/waiting-to-exhale-1995");
    await p2.getByRole("button", { name: "Add to watchlist" }).click();
    await expect(p2.getByTestId("action-status")).toHaveText("Saved to watchlist");

    const mine = await exportData(page);
    expect(mine.watchlist.map((w: { movie_id: number }) => w.movie_id)).toEqual([3]);

    await gotoReady(page, "/profile");
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "Clear my activity" }).click();
    await expect(page.getByText("Your data was cleared.")).toBeVisible();
    expect((await exportData(page)).watchlist).toHaveLength(0);
    // the other visitor is unaffected
    expect((await exportData(p2)).watchlist.map((w: { movie_id: number }) => w.movie_id)).toEqual([4]);
    await other.close();
  });

  test("the export download link returns a JSON attachment", async ({ page }) => {
    await gotoReady(page, "/movie/5/father-of-the-bride-part-ii-1995");
    await page.getByRole("button", { name: "Mark watched" }).click();
    await expect(page.getByTestId("action-status")).toHaveText("Marked as watched");
    await gotoReady(page, "/profile");
    const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download my data (JSON)" }).click()]);
    expect(dl.suggestedFilename()).toBe("cinematch-data.json");
  });
});
