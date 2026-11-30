import { devLogin, expect, gotoReady, hydrated, test } from "./fixtures";

const PAGES: { url: string; allowed: string[]; heading: string }[] = [
  { url: "/admin/catalogue", allowed: ["super_admin", "content_admin"], heading: "Catalogue" },
  { url: "/admin/sync", allowed: ["super_admin", "ml_admin", "content_admin"], heading: "Metadata sync" },
  { url: "/admin/media", allowed: ["super_admin", "content_admin"], heading: "Poster and trailer health" },
  { url: "/admin/analytics", allowed: ["super_admin", "analyst"], heading: "Search and engagement analytics" },
  { url: "/admin/users", allowed: ["super_admin", "moderator"], heading: "Users" },
  { url: "/admin/privacy", allowed: ["super_admin"], heading: "Privacy requests" },
  { url: "/admin/flags", allowed: ["super_admin"], heading: "Feature flags" },
  { url: "/admin/settings", allowed: ["super_admin"], heading: "Application settings" },
  { url: "/admin/health", allowed: ["super_admin", "ml_admin", "content_admin"], heading: "System health" },
  { url: "/admin/models", allowed: ["super_admin", "ml_admin", "analyst"], heading: "Model registry" },
];
const PERSONAS = ["member", "super_admin", "moderator", "analyst", "content_admin", "ml_admin"];

test.describe("admin modules (dev-mock auth, local store)", () => {
  test("signed-out visitors see sign-in required on every module", async ({ page }) => {
    await gotoReady(page, "/");
    for (const p of PAGES) {
      await gotoReady(page, p.url);
      await expect(page.getByTestId("admin-signin-required"), p.url).toBeVisible();
    }
  });

  test("role matrix: each persona sees only the modules its role allows", async ({ page }) => {
    test.setTimeout(180_000);
    await gotoReady(page, "/");
    for (const persona of PERSONAS) {
      await devLogin(page, persona);
      for (const p of PAGES) {
        await gotoReady(page, p.url);
        if (p.allowed.includes(persona)) await expect(page.getByRole("heading", { level: 1, name: p.heading }), `${persona} ${p.url}`).toBeVisible();
        else await expect(page.getByTestId("admin-forbidden"), `${persona} ${p.url}`).toBeVisible();
      }
    }
  });

  test("empty states are honest and never show sample numbers", async ({ page }) => {
    await gotoReady(page, "/");
    await devLogin(page, "super_admin");
    await gotoReady(page, "/admin/media");
    await expect(page.getByTestId("admin-empty")).toContainText("No TMDB records yet");
    await gotoReady(page, "/admin/sync");
    await expect(page.getByTestId("admin-empty").first()).toContainText("No sync has run yet");
    await expect(page.getByText("forbid ML-training use")).toBeVisible();
    await gotoReady(page, "/admin/health");
    await expect(page.getByRole("cell", { name: "not configured" }).first()).toBeVisible();
  });

  test("feature flag toggle works from the UI and is audited; announcement banner shows site-wide and is text-only", async ({ page }) => {
    await gotoReady(page, "/");
    await devLogin(page, "super_admin");

    await gotoReady(page, "/admin/flags");
    const sw = page.getByRole("switch", { name: /feed_exploration on/ });
    await sw.click();
    await expect(page.getByRole("switch", { name: /feed_exploration off/ })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "feed_exploration is now off" })).toBeVisible();
    await page.getByRole("switch", { name: /feed_exploration off/ }).click();
    await expect(page.getByRole("switch", { name: /feed_exploration on/ })).toBeVisible();

    await gotoReady(page, "/admin/settings");
    await hydrated(page.getByRole("textbox", { name: /Site announcement/ }));
    await page.getByRole("textbox", { name: /Site announcement/ }).fill("<b>bad</b>");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status").filter({ hasText: /plain text/i })).toBeVisible();
    await page.getByRole("textbox", { name: /Site announcement/ }).fill("Planned maintenance tonight");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Announcement published" })).toBeVisible();
    // The action ends with router.refresh(); navigating away mid-fetch makes Firefox abort it (NS_BINDING_ABORTED), so let it settle first.
    await page.waitForLoadState("networkidle");
    await gotoReady(page, "/");
    await expect(page.getByTestId("announcement")).toHaveText("Planned maintenance tonight");
    await gotoReady(page, "/admin/settings");
    await page.getByRole("textbox", { name: /Site announcement/ }).fill("");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Announcement cleared" })).toBeVisible();
    // Clearing also triggers router.refresh(). Let the RSC stream settle before
    // navigating: Firefox otherwise reports a cancelled input stream as a page error.
    await page.waitForLoadState("networkidle");
    await gotoReady(page, "/");
    await expect(page.getByTestId("announcement")).toHaveCount(0);

    await gotoReady(page, "/admin/audit");
    await expect(page.getByRole("cell", { name: "admin.flag_set" }).first()).toBeVisible();
    await expect(page.getByRole("cell", { name: "admin.setting_set" }).first()).toBeVisible();
  });

  test("erase user data needs the typed word and a confirmation dialog; cancelling deletes nothing", async ({ page }) => {
    await gotoReady(page, "/");
    await devLogin(page, "super_admin");
    await gotoReady(page, "/admin/users");
    const erase = page.getByRole("button", { name: /Erase this user/ });
    await hydrated(page.getByLabel("User id"));
    await page.getByLabel("User id").fill("dev-nobody");
    await expect(erase).toBeDisabled();
    await page.getByLabel(/Type ERASE/).fill("ERASE");
    await expect(erase).toBeEnabled();

    let dialogs = 0;
    page.once("dialog", (d) => (dialogs++, d.dismiss()));
    await erase.click();
    await expect.poll(() => dialogs).toBe(1);
    await expect(page.getByRole("status").filter({ hasText: "Erased" })).toHaveCount(0);

    page.once("dialog", (d) => d.accept());
    await erase.click();
    await expect(page.getByRole("status").filter({ hasText: /Erased: user_events 0/ })).toBeVisible();
    // The action ends with router.refresh(); navigating away mid-fetch makes Firefox abort it (NS_BINDING_ABORTED), so let it settle first.
    await page.waitForLoadState("networkidle");
    await gotoReady(page, "/admin/privacy");
    await expect(page.getByRole("cell", { name: "admin_erasure" }).first()).toBeVisible();
  });

  test("moderators do not see the erase control", async ({ page }) => {
    await gotoReady(page, "/");
    await devLogin(page, "moderator");
    await gotoReady(page, "/admin/users");
    await expect(page.getByRole("heading", { level: 1, name: "Users" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Erase this user/ })).toHaveCount(0);
  });
});
