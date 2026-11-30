import { expect, gotoReady, test } from "./fixtures";

test.describe("discovery pages", () => {
  test("hub lists computed pools, genres and honest 'not available' pools", async ({ page }) => {
    await gotoReady(page, "/discover");
    await expect(page.getByRole("heading", { level: 1, name: "Discover" })).toBeVisible();
    for (const t of ["Popular", "Highest rated", "Recent releases", "Classics", "Modern favourites"]) await expect(page.getByRole("link", { name: new RegExp(`^${t}`) })).toBeVisible();
    await expect(page.getByRole("list", { name: "Genres" }).getByRole("link", { name: "Drama" })).toBeVisible();
    await expect(page.getByText("not available yet").first()).toBeVisible();
  });

  test("pool page shows a paginated grid and explains how it is built", async ({ page }) => {
    await gotoReady(page, "/discover/top-rated");
    await expect(page.getByTestId("pool-blurb")).toContainText("at least 50 ratings");
    expect(await page.getByTestId("movie-card").count()).toBe(48);
    await page.getByRole("link", { name: "Next" }).click();
    await expect(page).toHaveURL(/page=2/);
    await expect(page.getByRole("link", { name: "Previous" })).toBeVisible();
  });

  test("top-rated respects its vote threshold and ordering", async ({ request }) => {
    const r = await (await request.get("/api/search?sort=rating&minVotes=50&limit=60")).json();
    const ratings = r.items.map((m: { avgRating: number }) => m.avgRating);
    expect([...ratings].sort((a: number, b: number) => b - a)).toEqual(ratings);
    expect(Math.min(...r.items.map((m: { ratingCount: number }) => m.ratingCount))).toBeGreaterThanOrEqual(50);
  });

  test("recent releases are sorted newest first", async ({ request }) => {
    const r = await (await request.get("/api/search?sort=year&minVotes=10&limit=40")).json();
    const years = r.items.map((m: { year: number }) => m.year);
    expect([...years].sort((a: number, b: number) => b - a)).toEqual(years);
    expect(years[0]).toBeGreaterThanOrEqual(2016);
  });

  test("TMDB-dependent pools say so instead of showing invented data; unknown pool is a 404", async ({ page }) => {
    await gotoReady(page, "/discover/now-playing");
    await expect(page.getByTestId("pool-unavailable")).toContainText("TMDB");
    expect(await page.getByTestId("movie-card").count()).toBe(0);
    const res = await page.goto("/discover/not-a-pool");
    expect(res?.status()).toBe(404);
  });
});
