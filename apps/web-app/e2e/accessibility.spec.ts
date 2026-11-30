import AxeBuilder from "@axe-core/playwright";
import fs from "node:fs";
import path from "node:path";
import { devLogin, expect, gotoReady, test } from "./fixtures";

const PAGES = [
  ["home", "/"],
  ["search", "/search?q=star"],
  ["search-empty", "/search?q=zzzzqqqq"],
  ["movie", "/movie/1/toy-story-1995"],
  ["discover", "/discover"],
  ["discover-pool", "/discover/top-rated"],
  ["mood-hub", "/mood"],
  ["mood-detail", "/mood/cozy"],
  ["collections-hub", "/collections"],
  ["collection-detail", "/collections/hidden-gems"],
  ["how-it-works", "/how-it-works"],
  ["settings", "/settings"],
  ["feed", "/feed"],
  ["watchlist", "/watchlist"],
  ["history", "/history"],
  ["profile", "/profile"],
  ["signin", "/signin"],
  ["about", "/about"],
  ["credits", "/credits"],
  ["privacy", "/privacy"],
  ["admin-overview", "/admin"],
  ["admin-ml", "/admin/ml"],
  ["admin-audit", "/admin/audit"],
  ["admin-roles", "/admin/roles"],
  ["admin-catalogue", "/admin/catalogue"],
  ["admin-sync", "/admin/sync"],
  ["admin-media", "/admin/media"],
  ["admin-analytics", "/admin/analytics"],
  ["admin-users", "/admin/users"],
  ["admin-privacy", "/admin/privacy"],
  ["admin-flags", "/admin/flags"],
  ["admin-settings", "/admin/settings"],
  ["admin-health", "/admin/health"],
  ["admin-models", "/admin/models"],
] as const;
const REPORT = path.resolve(import.meta.dirname, "../test-results/a11y-findings.jsonl");

test.describe("axe (WCAG 2.x A/AA) - no serious or critical violations", () => {
  for (const [w, h] of [[390, 800], [1280, 900]]) {
    for (const [slug, url] of PAGES) {
      test(`${slug} @ ${w}px`, async ({ page }) => {
        await page.setViewportSize({ width: w, height: h });
        await gotoReady(page, "/");
        if (slug.startsWith("admin")) await devLogin(page, "super_admin");
        await page.goto(url);
        await page.waitForLoadState("networkidle");
        await expect(page.locator("[aria-busy=true]")).toHaveCount(0);
        const res = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
        fs.mkdirSync(path.dirname(REPORT), { recursive: true });
        fs.appendFileSync(REPORT, JSON.stringify({ page: slug, width: w, violations: res.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, sample: v.nodes[0]?.html.slice(0, 120) })), passes: res.passes.length }) + "\n");
        const serious = res.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
        expect(serious.map((v) => `${v.id}: ${v.nodes[0]?.html.slice(0, 100)}`)).toEqual([]);
        // Moderate/minor findings are recorded in the report, not hidden.
      });
    }
  }
});

test.describe("structure and keyboard", () => {
  test("every page has exactly one h1 and no skipped heading levels", async ({ page }) => {
    test.setTimeout(240_000);
    await gotoReady(page, "/");
    await devLogin(page, "super_admin");
    for (const [slug, url] of PAGES) {
      await page.goto(url);
      await page.waitForLoadState("networkidle");
      const levels = await page.evaluate(() => [...document.querySelectorAll("h1,h2,h3,h4,h5,h6")].filter((h) => (h as HTMLElement).offsetParent !== null).map((h) => Number(h.tagName[1])));
      expect(levels.filter((l) => l === 1), `${slug}: h1 count`).toHaveLength(1);
      let prev = 0;
      for (const l of levels) {
        expect(l - prev, `${slug}: heading jumps from h${prev} to h${l}`).toBeLessThanOrEqual(1);
        prev = l;
      }
    }
  });

  test("skip link is the first tab stop, becomes visible and moves focus to main content", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoReady(page, "/");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to content" });
    await expect(skip).toBeFocused();
    expect((await skip.boundingBox())!.y).toBeGreaterThanOrEqual(0);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#main$/);
  });

  test("keyboard-only: every focused control shows a visible focus indicator", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoReady(page, "/");
    const bad: string[] = [];
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press("Tab");
      const r = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement;
        if (!el || el === document.body) return null;
        const s = getComputedStyle(el);
        const ring = (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 2) || (s.boxShadow !== "none" && s.boxShadow !== "");
        return { ring, tag: `${el.tagName} ${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 25)}` };
      });
      if (r && !r.ring) bad.push(r.tag);
    }
    expect(bad, "focused without a visible indicator").toEqual([]);
  });

  test("movie page is fully operable by keyboard (watchlist toggle + star rating arrows)", async ({ page }) => {
    await gotoReady(page, "/movie/1/toy-story-1995");
    await page.getByRole("button", { name: "Add to watchlist" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("action-status")).toHaveText("Saved to watchlist");
    await page.getByRole("radio", { name: "2 stars" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("radio", { name: "3 stars" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("action-status")).toHaveText("Rated 3/5");
  });

  test("controls have accessible names (icon buttons, forms, nav landmarks)", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await gotoReady(page, "/feed");
    await expect(page.getByRole("navigation", { name: "Primary mobile" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Not interested in/ }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "CineMatch AI home" })).toBeVisible();
    await expect(page.getByRole("main")).toHaveCount(1);
    await gotoReady(page, "/search");
    for (const l of ["Genre", "From year", "To year", "Min rating", "Sort"]) await expect(page.getByLabel(l)).toBeVisible();
  });
});

test.describe("motion", () => {
  test("reduced motion: transitions collapse and the hero swaps instantly", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await gotoReady(page, "/");
    const dur = await page.evaluate(() => {
      const el = document.querySelector(".card-lift")!;
      return parseFloat(getComputedStyle(el).transitionDuration);
    });
    expect(dur).toBeLessThan(0.01);
    const first = await page.getByTestId("hero").getByRole("heading", { level: 1 }).textContent();
    await page.getByRole("button", { name: "Next featured film" }).click();
    await expect(page.getByTestId("hero").getByRole("heading", { level: 1 })).not.toHaveText(first!, { timeout: 500 });
    await page.getByRole("button", { name: "Next featured film" }).click();
    expect(await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length)).toBeLessThanOrEqual(1);
  });

  test("default motion: no infinite animation loop runs on a loaded page", async ({ page }) => {
    await gotoReady(page, "/");
    await page.waitForLoadState("networkidle");
    await expect(page.locator("[aria-busy=true]")).toHaveCount(0);
    const loops = await page.evaluate(() => document.getAnimations().filter((a) => (a.effect?.getComputedTiming().iterations ?? 1) === Infinity).map((a) => a.id || (a as CSSAnimation).animationName));
    expect(loops).toEqual([]);
  });

  for (const [w, h] of [[390, 844], [1280, 800]]) {
    for (const [slug, url] of [["home", "/"], ["search", "/search?q=star"], ["movie", "/movie/1/toy-story-1995"], ["feed", "/feed"]] as const) {
      test(`layout shift stays under 0.1: ${slug} @ ${w}px`, async ({ page }) => {
        await page.setViewportSize({ width: w, height: h });
        await page.addInitScript(() => {
          (window as unknown as { __cls: number }).__cls = 0;
          new PerformanceObserver((list) => {
            for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!e.hadRecentInput) (window as unknown as { __cls: number }).__cls += e.value;
          }).observe({ type: "layout-shift", buffered: true });
        });
        const cdp = await page.context().newCDPSession(page);
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 }); // slow device: exposes loading-state layout shifts
        await gotoReady(page, url);
        await page.waitForLoadState("networkidle");
        await page.mouse.wheel(0, 1200);
        await page.waitForTimeout(500);
        const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
        fs.appendFileSync(path.resolve(import.meta.dirname, "../test-results/cls.jsonl"), JSON.stringify({ slug, w, cls }) + "\n");
        expect(cls).toBeLessThan(0.1);
      });
    }
  }
});

test("320px: every bottom-nav destination is reachable and usable", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await gotoReady(page, "/");
  const nav = page.getByRole("navigation", { name: "Primary mobile" });
  for (const [name, url] of [["Search", /\/search$/], ["For You", /\/feed$/], ["Watchlist", /\/watchlist$/], ["Profile", /\/profile$/], ["Home", /\/$/]] as const) {
    await nav.getByRole("link", { name }).click();
    await expect(page).toHaveURL(url);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
});
