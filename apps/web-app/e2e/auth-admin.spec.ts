import { csrfToken, devLogin, expect, gotoReady, hydrated, test } from "./fixtures";

test.describe("authentication (dev-mock only) and admin", () => {
  test.describe.configure({ mode: "serial" }); // dev-member sessions are revoked by the sign-out-all test
  test("sign-in page is honest: real providers disabled, mock clearly labelled", async ({ page }) => {
    await gotoReady(page, "/signin");
    await expect(page.getByRole("button", { name: /Continue with Google/ })).toBeDisabled();
    await expect(page.getByRole("button", { name: /Continue with email code/ })).toBeDisabled();
    await expect(page.getByTestId("auth-blocked")).toContainText("not available");
    await expect(page.getByTestId("dev-mock")).toContainText("not real authentication");
  });

  test("signed-out visitor and plain member are refused in /admin, APIs return 401/403", async ({ page }) => {
    await gotoReady(page, "/admin");
    await expect(page.getByTestId("admin-signin-required")).toBeVisible();
    expect((await page.request.get("/api/admin/overview")).status()).toBe(401);

    await page.goto("/signin");
    await page.getByRole("button", { name: "Member (no admin role)" }).click();
    await expect(page).toHaveURL(/\/profile/);
    await page.goto("/admin");
    await expect(page.getByTestId("admin-forbidden")).toBeVisible();
    for (const p of ["/api/admin/overview", "/api/admin/audit", "/api/admin/roles"]) expect((await page.request.get(p)).status()).toBe(403);
  });

  test("role-specific access: analyst sees ML + audit, not roles; moderator only overview", async ({ page }) => {
    await gotoReady(page, "/");
    await devLogin(page, "analyst");
    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
    await expect(page.getByRole("link", { name: "ML evaluation" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Roles" })).toHaveCount(0);
    await page.goto("/admin/roles");
    await expect(page.getByTestId("admin-forbidden")).toBeVisible();
    await page.goto("/admin/ml");
    await expect(page.getByRole("heading", { name: "ML evaluation" })).toBeVisible();

    await devLogin(page, "moderator");
    await page.goto("/admin/audit");
    await expect(page.getByTestId("admin-forbidden")).toBeVisible();
    expect((await page.request.get("/api/admin/audit")).status()).toBe(403);
  });

  test("super admin: ML page shows real evaluation numbers and role changes are audited", async ({ page }) => {
    await gotoReady(page, "/");
    await devLogin(page, "super_admin");
    await page.goto("/admin/ml");
    const popular = page.getByRole("row", { name: /Most popular/ });
    await expect(popular).toContainText("0.0792");
    await expect(page.getByRole("row", { name: /User-kNN/ })).toContainText("0.1088");

    await page.goto("/admin/roles");
    await hydrated(page.getByLabel("User id"));
    await page.getByLabel("User id").fill("e2e-user");
    await page.getByRole("form", { name: "Manage roles" }).locator("select").selectOption("analyst");
    await page.getByRole("button", { name: "Grant" }).click();
    await expect(page.getByText("Role granted (audited).")).toBeVisible();
    await page.goto("/admin/audit");
    await expect(page.getByRole("cell", { name: "admin.role_grant" }).first()).toBeVisible();
  });

  test("admin overview never shows invented numbers", async ({ page }) => {
    await gotoReady(page, "/");
    await devLogin(page, "super_admin");
    await page.goto("/admin");
    await expect(page.getByText("Real poster coverage").locator("..")).toContainText("0.0%");
    await expect(page.getByText("Not available yet")).toBeVisible();
  });

  test("missing/invalid CSRF is rejected on admin writes; foreign origin too", async ({ page }) => {
    await gotoReady(page, "/");
    await devLogin(page, "super_admin");
    const origin = new URL(page.url()).origin;
    const body = { userId: "x", role: "analyst" };
    expect((await page.request.post("/api/admin/roles", { headers: { origin }, data: body })).status()).toBe(403);
    expect((await page.request.post("/api/admin/roles", { headers: { origin, "x-csrf-token": "bad" }, data: body })).status()).toBe(403);
    const token = await csrfToken(page);
    expect((await page.request.post("/api/admin/roles", { headers: { origin: "https://evil.example", "x-csrf-token": token }, data: body })).status()).toBe(403);
    expect((await page.request.post("/api/admin/roles", { headers: { origin, "x-csrf-token": token }, data: body })).status()).toBe(200);
  });

  test("logout revokes the server session; the stolen cookie stops working", async ({ page, context, browser, request, browserName }) => {
    await gotoReady(page, "/");
    await devLogin(page, "member");
    const sid = (await context.cookies()).find((c) => c.name === "cm_sid")!;
    expect(sid.httpOnly).toBe(true);
    // Playwright's WebKit cookie jar reports Lax cookies as "None", so the policy is asserted on the raw Set-Cookie header in every browser.
    const login = await request.post("/api/dev/login", { headers: { origin: new URL(page.url()).origin }, data: { persona: "member" } });
    expect(login.headers()["set-cookie"]).toMatch(/cm_sid=[^\n]*SameSite=lax/i);
    if (browserName !== "webkit") expect(sid.sameSite).toBe("Lax");
    await gotoReady(page, "/profile");
    await expect(page.getByTestId("identity-kind")).toContainText("Signed in as dev-member");
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();

    const thief = await browser.newContext({ baseURL: test.info().project.use.baseURL });
    await thief.addCookies([{ name: "cm_sid", value: sid.value, domain: sid.domain, path: "/" }]);
    expect((await thief.request.get("/api/me")).status()).toBe(401);
    await thief.close();
    expect((await page.request.get("/api/me")).status()).toBe(401);
  });

  test("sign out of all devices revokes other sessions", async ({ page, browser }) => {
    await gotoReady(page, "/");
    await devLogin(page, "member");
    const second = await browser.newContext({ baseURL: test.info().project.use.baseURL });
    const p2 = await second.newPage();
    await gotoReady(p2, "/");
    await devLogin(p2, "member");
    expect((await p2.request.get("/api/me")).status()).toBe(200);
    await gotoReady(page, "/profile");
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "Sign out of all devices" }).click();
    await expect(page).toHaveURL(/\/$/);
    expect((await p2.request.get("/api/me")).status()).toBe(401);
    await second.close();
  });

  test("guest activity merges into the account on sign-in", async ({ page }) => {
    await gotoReady(page, "/movie/7/sabrina-1995");
    await page.getByRole("button", { name: "Add to watchlist" }).click();
    await expect(page.getByTestId("action-status")).toHaveText("Saved to watchlist");
    await page.goto("/signin");
    await page.getByRole("button", { name: "Member (no admin role)" }).click();
    await expect(page).toHaveURL(/\/profile/);
    await page.goto("/watchlist");
    await expect(page.getByTestId("movie-grid")).toContainText("Sabrina");
    await expect(page.getByText("Saved on this device as a guest")).toHaveCount(0);
  });

  test("open redirect attempts on login-style params stay on-site", async ({ page }) => {
    await page.goto("/signin?error=https://evil.example");
    expect(new URL(page.url()).origin).toBe(new URL(test.info().project.use.baseURL!).origin);
  });
});
