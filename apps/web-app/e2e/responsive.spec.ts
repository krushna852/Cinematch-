import fs from "node:fs";
import path from "node:path";
import { devLogin, expect, gotoReady, test } from "./fixtures";

const WIDTHS = [320, 360, 390, 480, 768, 1024, 1280, 1440];
const PAGES: { slug: string; url: string; admin?: boolean }[] = [
  { slug: "home", url: "/" },
  { slug: "search", url: "/search?q=star" },
  { slug: "search-empty", url: "/search?q=zzzzqqqq" },
  { slug: "movie", url: "/movie/1/toy-story-1995" },
  { slug: "discover", url: "/discover" },
  { slug: "discover-pool", url: "/discover/top-rated" },
  { slug: "mood-detail", url: "/mood/cozy" },
  { slug: "collection-detail", url: "/collections/hidden-gems" },
  { slug: "how-it-works", url: "/how-it-works" },
  { slug: "settings", url: "/settings" },
  { slug: "feed", url: "/feed" },
  { slug: "watchlist", url: "/watchlist" },
  { slug: "profile", url: "/profile" },
  { slug: "signin", url: "/signin" },
  { slug: "about", url: "/about" },
  { slug: "admin-overview", url: "/admin", admin: true },
  { slug: "admin-ml", url: "/admin/ml", admin: true },
  { slug: "admin-roles", url: "/admin/roles", admin: true },
  { slug: "admin-catalogue", url: "/admin/catalogue", admin: true },
  { slug: "admin-analytics", url: "/admin/analytics", admin: true },
  { slug: "admin-users", url: "/admin/users", admin: true },
  { slug: "admin-flags", url: "/admin/flags", admin: true },
  { slug: "admin-health", url: "/admin/health", admin: true },
];

// Routine runs write screenshots only to the ignored Playwright results folder. Refresh
// tracked reference screenshots intentionally with CINEMATCH_UPDATE_VISUAL_BASELINES=1.
const SHOTS = process.env.CINEMATCH_UPDATE_VISUAL_BASELINES === "1"
  ? path.resolve(import.meta.dirname, "../../../docs/architecture/e2e-screenshots")
  : path.resolve(import.meta.dirname, "../test-results/e2e-screenshots");
const REPORT = path.resolve(import.meta.dirname, "../test-results/responsive-findings.jsonl");

/** Runs inside the page. Returns layout findings for the current viewport. */
function auditLayout() {
  const vw = window.innerWidth;
  const out = { overflow: document.documentElement.scrollWidth - vw, offscreen: [] as string[], clipped: [] as string[], headerOverlap: [] as string[], wrapped: [] as string[], small: [] as string[], tinyBelow24: [] as string[] };
  const visible = (el: Element) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none";
  };
  const insideScroller = (el: Element) => {
    for (let p: Element | null = el.parentElement; p; p = p.parentElement) {
      const o = getComputedStyle(p).overflowX;
      if ((o === "auto" || o === "scroll") && p.scrollWidth > p.clientWidth) return true;
      if (o === "hidden" || o === "clip") return true; // intentionally clipped container (e.g. loading skeleton row)
    }
    return false;
  };
  const label = (el: Element) => `${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}.${(el.className?.toString() ?? "").split(" ").slice(0, 2).join(".")} "${(el.textContent ?? "").trim().slice(0, 30)}"`;

  for (const el of document.body.querySelectorAll("*")) {
    if (!visible(el) || el.closest("svg") || el.closest(".sr-only")) continue;
    const r = el.getBoundingClientRect();
    if ((r.right > vw + 1 || r.left < -1) && !insideScroller(el) && getComputedStyle(el).position !== "fixed") out.offscreen.push(label(el));
    const s = getComputedStyle(el);
    if (el.scrollWidth > el.clientWidth + 1 && (s.overflowX === "hidden" || s.overflowX === "clip") && s.textOverflow !== "ellipsis" && !s.webkitLineClamp?.toString().match(/[1-9]/) && s.display !== "inline" && (el.textContent ?? "").trim().length > 0 && !el.classList.contains("poster-frame") && !el.classList.contains("panel"))
      out.clipped.push(label(el));
  }
  // interactive controls
  for (const el of document.querySelectorAll("a[href], button, input, select, [role=radio], [role=option]")) {
    if (!visible(el) || el.closest(".sr-only") || el.classList.contains("skip-link")) continue;
    const r = el.getBoundingClientRect();
    if (r.height < 44 || r.width < 44) out.small.push(`${label(el)} ${Math.round(r.width)}x${Math.round(r.height)}`);
    if (r.height < 24 || r.width < 24) out.tinyBelow24.push(`${label(el)} ${Math.round(r.width)}x${Math.round(r.height)}`);
  }
  // control labels (header, nav, buttons) must stay on one line
  for (const el of document.querySelectorAll("header a, header button, nav a, .btn")) {
    if (!visible(el)) continue;
    const tops = new Set<number>();
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!(n.textContent ?? "").trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) if (r.width > 0) tops.add(Math.round(r.top / 8));
    }
    const text = (el.textContent ?? "").trim();
    if (tops.size > 1 && text.length < 24) out.wrapped.push(label(el));
  }
  // header controls must not overlap each other
  const items = [...document.querySelectorAll("header a, header button, header input")].filter(visible).map((e) => ({ e, r: e.getBoundingClientRect() }));
  for (let i = 0; i < items.length; i++)
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i].r;
      const b = items[j].r;
      if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.headerOverlap.push(`${label(items[i].e)} x ${label(items[j].e)}`);
    }
  return out;
}

test.describe.configure({ mode: "parallel" });

for (const w of WIDTHS) {
  test.describe(`viewport ${w}px`, () => {
    test.use({ viewport: { width: w, height: w < 1024 ? 800 : 900 } });

    for (const pg of PAGES) {
      test(`${pg.slug}`, async ({ page }) => {
        await gotoReady(page, "/");
        if (pg.admin) await devLogin(page, "super_admin");
        await page.goto(pg.url);
        await page.waitForLoadState("networkidle");
        await expect(page.locator("[aria-busy=true]")).toHaveCount(0); // loading skeleton gone
        await page.evaluate(() => document.fonts.ready);

        const f = await page.evaluate(auditLayout);
        fs.mkdirSync(path.dirname(REPORT), { recursive: true });
        fs.appendFileSync(REPORT, JSON.stringify({ width: w, page: pg.slug, ...f, small: f.small.length, smallList: f.small.slice(0, 12), tinyList: f.tinyBelow24 }) + "\n");

        expect.soft(f.overflow, `horizontal overflow ${f.overflow}px`).toBeLessThanOrEqual(0);
        expect.soft(f.offscreen, "elements outside the viewport").toEqual([]);
        expect.soft(f.clipped, "clipped text").toEqual([]);
        expect.soft(f.headerOverlap, "overlapping header controls").toEqual([]);
        expect.soft(f.wrapped, "control labels wrapped onto several lines").toEqual([]);
        expect.soft(f.tinyBelow24, "controls under 24x24 CSS px (WCAG 2.2 AA 2.5.8)").toEqual([]);

        // navigation mode
        const bottom = page.getByRole("navigation", { name: "Primary mobile" });
        const top = page.getByRole("navigation", { name: "Primary", exact: true });
        if (w < 1024) { // bottom navigation below the lg breakpoint (ADR-014)
          await expect.soft(bottom).toBeVisible();
          await expect.soft(top).toBeHidden();
          // fixed bar must not hide the footer: scroll to the end and compare positions
          await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
          const [navTop, lastBottom] = await page.evaluate(() => [
            document.querySelector("nav[aria-label='Primary mobile']")!.getBoundingClientRect().top,
            document.querySelector("footer")!.getBoundingClientRect().bottom,
          ]);
          expect.soft(lastBottom, "footer content hidden behind the bottom nav").toBeLessThanOrEqual(navTop + 2);
        } else {
          await expect.soft(top).toBeVisible();
          await expect.soft(bottom).toBeHidden();
        }

        await page.evaluate(() => window.scrollTo(0, 0));
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: path.join(SHOTS, `${pg.slug}-${w}.jpg`), type: "jpeg", quality: 55 });
      });
    }
  });
}
