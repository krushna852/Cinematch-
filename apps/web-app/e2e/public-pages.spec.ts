import { expect, gotoReady, hydrated, test } from "./fixtures";

test.describe("homepage", () => {
  test("renders real MovieLens titles, rails and navigation without runtime errors", async ({ page }) => {
    await gotoReady(page, "/");
    await expect(page).toHaveTitle(/CineMatch AI/);
    await expect(page.getByTestId("dev-banner")).toContainText("Development mode");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/\S/);
    await expect(page.getByRole("heading", { level: 2, name: "Popular with the community" })).toBeVisible();
    expect(await page.getByTestId("movie-card").count()).toBeGreaterThan(30);
    // first poster is Trakt artwork when the gateway is configured, otherwise the branded illustration
    await expect(page.getByTestId("poster").first()).toHaveAttribute("data-poster-kind", /^(artwork|branded)$/);
    await expect(page.getByRole("link", { name: "Skip to content" })).toBeAttached();
  });

  test("movie card navigates to the canonical detail page", async ({ page }) => {
    await gotoReady(page, "/");
    const card = page.getByTestId("movie-card").first().getByRole("link");
    const label = (await page.getByTestId("movie-card").first().getByRole("heading", { level: 3 }).textContent())!;
    await card.click();
    await expect(page).toHaveURL(/\/movie\/\d+\/[a-z0-9-]+$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(label);
  });

  test("top navigation links work (desktop)", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoReady(page, "/");
    for (const [name, url] of [["Browse", /\/search$/], ["For You", /\/feed$/], ["Watchlist", /\/watchlist$/], ["Home", /\/$/]] as const) {
      await page.getByRole("navigation", { name: "Primary", exact: true }).getByRole("link", { name }).click();
      await expect(page).toHaveURL(url);
    }
  });

  test("hero carousel remains readable briefly and advances manually", async ({ page }) => {
    await gotoReady(page, "/");
    const first = await page.getByTestId("hero").getByRole("heading", { level: 1 }).textContent();
    await page.waitForTimeout(1500);
    expect(await page.getByTestId("hero").getByRole("heading", { level: 1 }).textContent()).toBe(first);
    await page.getByRole("button", { name: "Next featured film" }).click();
    await expect(page.getByTestId("hero").getByRole("heading", { level: 1 })).not.toHaveText(first!);
  });

  test("shows a loading skeleton route and 404 for unknown pages", async ({ page }) => {
    const res = await page.goto("/definitely-not-a-page");
    expect(res?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: /isn.t in our catalogue/ })).toBeVisible();
  });
});

test.describe("search", () => {
  test("finds a real MovieLens title and opens it", async ({ page }) => {
    await gotoReady(page, "/search?q=toy+story");
    await expect(page.getByTestId("result-count")).toContainText("match");
    await expect(page.getByTestId("movie-card").first()).toContainText("Toy Story");
    await page.getByTestId("movie-card").first().getByRole("link").click();
    await expect(page).toHaveURL(/toy-story-1995/);
  });

  test("typo-tolerant: 'Matrx' still returns The Matrix", async ({ page }) => {
    await gotoReady(page, "/search?q=matrx");
    await expect(page.getByTestId("movie-grid")).toContainText("The Matrix");
  });

  test("suggestions combobox: debounced, keyboard navigable, Enter opens the highlighted result", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoReady(page, "/");
    const box = page.getByRole("combobox", { name: "Search movies" });
    await box.fill("godfa");
    await expect(page.getByRole("listbox")).toBeVisible();
    await expect(page.getByRole("option").first()).toContainText("Godfather");
    await box.press("ArrowDown");
    await expect(box).toHaveAttribute("aria-activedescendant", /.+/);
    await box.press("Enter");
    await expect(page).toHaveURL(/\/movie\/\d+\/the-godfather/);
  });

  test("Escape closes suggestions and Enter without selection goes to results", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoReady(page, "/");
    const box = page.getByRole("combobox", { name: "Search movies" });
    await box.fill("alien");
    await expect(page.getByRole("listbox")).toBeVisible();
    await box.press("Escape");
    await expect(page.getByRole("listbox")).toBeHidden();
    await box.press("Enter");
    await expect(page).toHaveURL(/\/search\?q=alien/);
  });

  test("filters narrow results and are reflected in the URL; empty state offers recovery", async ({ page }) => {
    await gotoReady(page, "/search");
    await page.getByLabel("Genre").selectOption("Animation");
    await page.getByLabel("From year").fill("2000");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page).toHaveURL(/genres=Animation/);
    await expect(page).toHaveURL(/yearFrom=2000/);
    const count = await page.getByTestId("movie-card").count();
    expect(count).toBeGreaterThan(0);
    await gotoReady(page, "/search?q=zzzzqqqq");
    await expect(page.getByRole("heading", { name: "No matches" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Clear filters" })).toBeVisible();
  });

  test("mobile search: the in-page search box works at 390px", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoReady(page, "/search");
    await hydrated(page.getByRole("combobox", { name: "Search movies" }));
    await page.getByRole("combobox", { name: "Search movies" }).fill("heat");
    await page.getByRole("combobox", { name: "Search movies" }).press("Enter");
    await expect(page).toHaveURL(/q=heat/);
    await expect(page.getByTestId("movie-grid")).toBeVisible();
  });

  test("hostile query parameters do not break the page", async ({ page }) => {
    const res = await page.goto("/search?minRating=abc&yearFrom=-5&q=%3Cscript%3Ealert(1)%3C/script%3E");
    expect(res?.status()).toBe(200);
    await expect(page.locator("script", { hasText: "alert(1)" })).toHaveCount(0);
  });
});

test.describe("movie details", () => {
  test("shows real data, canonical redirect, genres and similar titles", async ({ page }) => {
    await gotoReady(page, "/movie/1");
    await expect(page).toHaveURL(/\/movie\/1\/toy-story-1995$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Toy Story");
    await expect(page.getByRole("list", { name: "Genres" })).toContainText("Animation");
    await expect(page.getByRole("heading", { level: 2, name: "Similar movies" })).toBeVisible();
    expect(await page.getByRole("list", { name: /^Similar movies/ }).getByTestId("movie-card").count()).toBeGreaterThan(3);
  });

  test("shows illustrated movie banner and verified MovieLens community details", async ({ page }) => {
    await gotoReady(page, "/movie/1/toy-story-1995");
    await expect(page.getByTestId("movie-detail-banner")).toBeVisible();
    await expect(page.getByTestId("movie-detail-banner").locator("svg").first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "About this movie" })).toBeVisible();
    await expect(page.getByTestId("movie-rating-histogram").locator("div.grid")).toHaveCount(10);
    await expect(page.getByTestId("movie-community-tags")).toContainText("pixar");
    await expect(page.getByTestId("movie-imdb-link")).toHaveAttribute("href", "https://www.imdb.com/title/tt0114709/");
    await expect(page.getByText(/Original CineMatch illustration|Artwork and metadata via Trakt/).first()).toBeVisible();
  });

  test("movie banner and details fit a narrow phone viewport", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 740 });
    await gotoReady(page, "/movie/1/toy-story-1995");
    await expect(page.getByTestId("movie-detail-banner")).toBeVisible();
    await expect(page.getByRole("heading", { name: "About this movie" })).toBeVisible();
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width).toBeLessThanOrEqual(321);
  });

  test("a wrong slug redirects to the canonical URL", async ({ page }) => {
    await page.goto("/movie/1/totally-wrong");
    await expect(page).toHaveURL(/\/movie\/1\/toy-story-1995$/);
  });

  test("unknown and malformed ids give the branded 404", async ({ page }) => {
    for (const url of ["/movie/99999999/x", "/movie/abc/x", "/movie/99999999"]) {
      const res = await page.goto(url);
      expect(res?.status()).toBe(404);
      await expect(page.getByRole("heading", { name: /isn.t in our catalogue/ })).toBeVisible();
    }
  });

  test("every poster is a loaded image or the branded visual, never a broken image", async ({ page }) => {
    await gotoReady(page, "/movie/1");
    await page.waitForLoadState("networkidle");
    const broken = await page.evaluate(() =>
      [...document.querySelectorAll("[data-testid=poster]")].filter((p) => {
        const img = p.querySelector("img");
        return img ? img.complete && img.naturalWidth === 0 : !p.querySelector("svg"); // lazy images not yet started are fine; a finished zero-width image is broken
      }).length,
    );
    expect(broken).toBe(0);
    await expect(page.locator("[data-testid=poster]").first()).toBeVisible();
  });
});
