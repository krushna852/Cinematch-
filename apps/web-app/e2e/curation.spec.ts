import { expect, gotoReady, test } from "./fixtures";

test.describe("moods, collections, surprise, explainability, settings", () => {
  test("mood hub lists moods and each mood page is a rule-based grid with a stated method", async ({ page }) => {
    await gotoReady(page, "/mood");
    await expect(page.getByRole("heading", { level: 1, name: "Browse by mood" })).toBeVisible();
    await page.getByRole("link", { name: /^Cozy and light/ }).click();
    await expect(page).toHaveURL(/\/mood\/cozy$/);
    await expect(page.getByTestId("curated-blurb")).toContainText("without horror");
    expect(await page.getByTestId("movie-card").count()).toBeGreaterThan(10);
    await expect(page.getByText(/MovieLens selection with at least \d+ ratings/)).toBeVisible(); // the stated, rule-based method
  });

  test("cozy mood never contains excluded genres (checked through the movie API)", async ({ page, request }) => {
    await gotoReady(page, "/mood/cozy");
    const hrefs = await page.getByTestId("movie-card").evaluateAll((els) => els.slice(0, 12).map((e) => (e.closest("a") ?? e.querySelector("a"))?.getAttribute("href") ?? ""));
    expect(hrefs.filter(Boolean).length).toBeGreaterThan(0);
    for (const h of hrefs.filter(Boolean)) {
      const id = /\/movie\/(\d+)/.exec(h)?.[1];
      const m = await (await request.get(`/api/movies/${id}`)).json();
      const genres: string[] = (m.movie ?? m).genres;
      for (const bad of ["Horror", "Thriller", "War", "Crime"]) expect(genres).not.toContain(bad);
    }
  });

  test("collections hub and detail, pagination, and unknown slugs are 404", async ({ page }) => {
    await gotoReady(page, "/collections/nineties");
    await expect(page.getByRole("heading", { level: 1, name: "The 1990s" })).toBeVisible();
    expect(await page.getByTestId("movie-card").count()).toBe(48);
    await page.getByRole("link", { name: "Next" }).click();
    await expect(page).toHaveURL(/page=2/);
    expect((await page.goto("/collections/nope"))?.status()).toBe(404);
    expect((await page.goto("/mood/nope"))?.status()).toBe(404);
  });

  test("Surprise me redirects to a real movie page and is never cached", async ({ request, page }) => {
    const r = await request.get("/surprise", { maxRedirects: 0 });
    expect(r.status()).toBe(307);
    expect(r.headers()["cache-control"]).toContain("no-store");
    expect(r.headers().location).toMatch(/^\/movie\/\d+$/);
    await gotoReady(page, "/mood");
    await page.getByTestId("surprise-link").click();
    await expect(page).toHaveURL(/\/movie\/\d+/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("Surprise me skips movies the user marked not interested", async ({ page, request }) => {
    await gotoReady(page, "/");
    // Surprise draws are random; sample several and make sure the hidden title is never returned.
    const first = (await request.get("/surprise", { maxRedirects: 0 })).headers().location;
    const id = Number(/\d+/.exec(first)![0]);
    const csrf = (await (await page.request.get("/api/session")).json()).csrfToken;
    const origin = new URL(page.url()).origin;
    const fb = await page.request.put(`/api/feedback/${id}`, { headers: { origin, "x-csrf-token": csrf }, data: { state: "not_interested" } });
    expect(fb.status()).toBeLessThan(300);
    for (let i = 0; i < 25; i++) {
      const loc = (await page.request.get("/surprise", { maxRedirects: 0 })).headers().location;
      expect(loc).not.toBe(`/movie/${id}`);
    }
  });

  test("how-it-works shows weights read from the code", async ({ page }) => {
    await gotoReady(page, "/how-it-works");
    await expect(page.getByTestId("weight-not_interested")).toContainText("-");
    await expect(page.getByTestId("weight-rate-5")).toContainText("3");
    await expect(page.getByText("popularity and user-based collaborative filtering score higher")).toBeVisible();
  });

  test("settings page has install guidance and links to privacy controls", async ({ page }) => {
    await gotoReady(page, "/settings");
    await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Install the app" })).toBeVisible();
    await expect(page.getByRole("main").getByRole("button", { name: "Download Web App Now" })).toBeVisible();
    await page.getByRole("link", { name: /Privacy controls/ }).click();
    await expect(page).toHaveURL(/\/profile/);
  });
});
