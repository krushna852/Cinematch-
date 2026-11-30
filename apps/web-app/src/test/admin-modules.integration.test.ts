import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { Client } from "./harness";
import { GET as sessionGET } from "@/app/api/session/route";
import { POST as devLoginPOST } from "@/app/api/dev/login/route";
import { POST as eventsPOST } from "@/app/api/events/route";
import { GET as sectionGET } from "@/app/api/admin/[section]/route";
import { GET as usersGET, DELETE as usersDELETE } from "@/app/api/admin/users/route";
import { GET as flagsGET, PUT as flagsPUT } from "@/app/api/admin/flags/route";
import { GET as settingsGET, PUT as settingsPUT } from "@/app/api/admin/settings/route";
import { POST as maintenancePOST } from "@/app/api/admin/maintenance/route";
import { GET as auditGET } from "@/app/api/admin/audit/route";
import { GET as exportGET } from "@/app/api/me/export/route";
import { DELETE as clearDELETE } from "@/app/api/me/history/route";
import { GET as feedGET } from "@/app/api/feed/route";
import { getAdminRepo } from "@/lib/store/backend";

async function session(c: Client) {
  const s = await c.call(sessionGET, "GET", "/api/session");
  c.csrf = s.json.csrfToken;
  return s.json;
}
async function as(persona: string) {
  const c = new Client();
  await session(c);
  expect((await c.call(devLoginPOST, "POST", "/api/dev/login", { body: { persona } })).status).toBe(200);
  await session(c);
  return c;
}
const get = (c: Client, name: string) => c.call(sectionGET, "GET", `/api/admin/${name}`, { params: { section: name } });

/** section -> roles that may read it (from ADMIN_PERMISSIONS). */
const MATRIX: Record<string, string[]> = {
  catalogue: ["super_admin", "content_admin"],
  sync: ["super_admin", "ml_admin", "content_admin"],
  media: ["super_admin", "content_admin"],
  analytics: ["super_admin", "analyst"],
  privacy: ["super_admin"],
  health: ["super_admin", "ml_admin", "content_admin"],
  models: ["super_admin", "ml_admin", "analyst"],
};
const PERSONAS = ["member", "super_admin", "moderator", "analyst", "content_admin", "ml_admin"];

describe("admin modules: server-side authorisation matrix", () => {
  it("anonymous gets 401 and unknown sections 404 on every read endpoint", async () => {
    const anon = new Client();
    for (const name of Object.keys(MATRIX)) expect((await get(anon, name)).status, name).toBe(401);
    for (const fn of [usersGET, flagsGET, settingsGET]) expect((await anon.call(fn, "GET", "/api/admin/x")).status).toBe(401);
    expect((await get(anon, "does-not-exist")).status).toBe(404);
    expect((await get(anon, "constructor")).status).toBe(404); // prototype keys must not resolve
  });

  it("each persona gets exactly the sections its role allows", async () => {
    for (const persona of PERSONAS) {
      const c = await as(persona);
      for (const [name, roles] of Object.entries(MATRIX)) {
        const r = await get(c, name);
        expect(r.status, `${persona} -> ${name}`).toBe(roles.includes(persona) ? 200 : 403);
      }
      expect((await c.call(usersGET, "GET", "/api/admin/users")).status, `${persona} users`).toBe(["super_admin", "moderator"].includes(persona) ? 200 : 403);
      expect((await c.call(flagsGET, "GET", "/api/admin/flags")).status, `${persona} flags`).toBe(persona === "super_admin" ? 200 : 403);
      expect((await c.call(settingsGET, "GET", "/api/admin/settings")).status, `${persona} settings`).toBe(persona === "super_admin" ? 200 : 403);
    }
  });

  it("writes are refused for non-super-admins even with valid CSRF and origin", async () => {
    for (const persona of ["moderator", "analyst", "content_admin", "ml_admin", "member"]) {
      const c = await as(persona);
      expect((await c.call(flagsPUT, "PUT", "/api/admin/flags", { body: { key: "feed_mmr", enabled: false } })).status, persona).toBe(403);
      expect((await c.call(settingsPUT, "PUT", "/api/admin/settings", { body: { key: "announcement", value: "x" } })).status, persona).toBe(403);
      expect((await c.call(usersDELETE, "DELETE", "/api/admin/users", { body: { userId: "dev-member", confirm: "ERASE" } })).status, persona).toBe(403);
    }
  });
});

describe("admin modules: data honesty", () => {
  it("empty analytics/sync/media report emptiness instead of invented numbers", async () => {
    const su = await as("super_admin");
    const sync = (await get(su, "sync")).json;
    expect(sync.hasRun).toBe(false);
    expect(sync.enriched).toBe(0);
    expect(sync.termsNote).toMatch(/forbid ML-training/);
    const media = (await get(su, "media")).json;
    expect(media.hasData).toBe(false);
    expect(media.poster.with).toBe(0);
    const cat = (await get(su, "catalogue")).json;
    expect(cat.editable).toBe(false);
    expect(cat.withRealPoster).toBe(0);
    const health = (await get(su, "health")).json;
    expect(health.checks.insforge).toBe("not configured");
    expect(health.notVerified).toContain("InsForge connectivity");
    expect(JSON.stringify(health)).not.toMatch(/SECRET|secret-0123/i); // no secret values in the health report
  });

  it("analytics aggregates real recorded events", async () => {
    const guest = new Client();
    await session(guest);
    for (const type of ["click", "click", "detail_view"]) {
      const r = await guest.call(eventsPOST, "POST", "/api/events", { body: { clientEventId: randomUUID(), movieId: 1, type, surface: "admin-test" } });
      expect(r.status).toBeLessThan(300);
    }
    const an = await as("analyst");
    const body = (await get(an, "analytics")).json;
    const click = body.engagement.byType.find((t: { type: string }) => t.type === "click");
    expect(click.n).toBeGreaterThanOrEqual(2);
    expect(body.engagement.bySurface.some((s: { surface: string }) => s.surface === "admin-test")).toBe(true);
    expect(body.search.note).toMatch(/not logged on purpose/);
  });
});

describe("admin modules: retention purge", () => {
  it("is super_admin only, needs CSRF, origin and the typed word, validates windows, and is audited", async () => {
    for (const persona of ["moderator", "analyst", "content_admin", "ml_admin", "member"]) {
      expect((await (await as(persona)).call(maintenancePOST, "POST", "/api/admin/maintenance", { body: { confirm: "PURGE" } })).status, persona).toBe(403);
    }
    expect((await new Client().call(maintenancePOST, "POST", "/api/admin/maintenance", { body: { confirm: "PURGE" } })).status).toBe(401);
    const su = await as("super_admin");
    expect((await su.call(maintenancePOST, "POST", "/api/admin/maintenance", { body: { confirm: "yes" } })).status).toBe(400);
    expect((await su.call(maintenancePOST, "POST", "/api/admin/maintenance", { body: { confirm: "PURGE", guestIdleDays: 1 } })).status).toBe(400);
    expect((await su.call(maintenancePOST, "POST", "/api/admin/maintenance", { body: { confirm: "PURGE" }, csrf: null })).status).toBe(403);
    expect((await su.call(maintenancePOST, "POST", "/api/admin/maintenance", { body: { confirm: "PURGE" }, origin: "https://evil.example" })).status).toBe(403);
    const ok = await su.call(maintenancePOST, "POST", "/api/admin/maintenance", { body: { confirm: "PURGE" } });
    expect(ok.status).toBe(200);
    expect(ok.json.policy).toEqual({ guestIdleDays: 180, sessionGraceDays: 7, rateLimitSeconds: 7200 });
    expect(Object.keys(ok.json.deleted).sort()).toEqual(["guests", "rate_limits", "sessions"]);
    const audit = (await su.call(auditGET, "GET", "/api/admin/audit")).json.items;
    expect(audit.some((a: { action: string }) => a.action === "admin.retention_purge")).toBe(true);
  });
});

describe("admin modules: privileged actions are validated, audited and reversible", () => {
  it("feature flags: validation, audit trail and real effect on the feed", async () => {
    const su = await as("super_admin");
    expect((await su.call(flagsPUT, "PUT", "/api/admin/flags", { body: { key: "not_a_flag", enabled: true } })).status).toBe(400);
    expect((await su.call(flagsPUT, "PUT", "/api/admin/flags", { body: { key: "feed_mmr", enabled: "yes" } })).status).toBe(400);
    expect((await su.call(flagsPUT, "PUT", "/api/admin/flags", { body: { key: "feed_mmr", enabled: false }, csrf: null })).status).toBe(403);
    expect((await su.call(flagsPUT, "PUT", "/api/admin/flags", { body: { key: "feed_mmr", enabled: false }, origin: "https://evil.example" })).status).toBe(403);

    const before = (await su.call(feedGET, "GET", "/api/feed?limit=20")).json.items.map((i: { movie: { id: number } }) => i.movie.id);
    const r = await su.call(flagsPUT, "PUT", "/api/admin/flags", { body: { key: "feed_mmr", enabled: false } });
    expect(r.status).toBe(200);
    expect(r.json.items.find((f: { key: string }) => f.key === "feed_mmr").enabled).toBe(false);
    expect((await getAdminRepo().flagOverrides()).feed_mmr).toBe(false);
    const off = (await su.call(feedGET, "GET", "/api/feed?limit=20")).json.items.map((i: { movie: { id: number } }) => i.movie.id);
    expect(off.length).toBeGreaterThan(0);
    expect(off).not.toEqual(before); // diversity re-rank removed, ordering changes
    await su.call(flagsPUT, "PUT", "/api/admin/flags", { body: { key: "feed_mmr", enabled: true } });

    const audit = (await su.call(auditGET, "GET", "/api/admin/audit")).json.items;
    const entry = audit.find((a: { action: string; detail: string }) => a.action === "admin.flag_set" && a.detail.includes('"after":false'));
    expect(entry).toBeTruthy();
    expect(JSON.parse(entry.detail)).toEqual({ before: true, after: false });
  });

  it("announcement setting: plain text only, length-limited, audited, clearable", async () => {
    const su = await as("super_admin");
    const put = (value: string) => su.call(settingsPUT, "PUT", "/api/admin/settings", { body: { key: "announcement", value } });
    expect((await put("<script>alert(1)</script>")).status).toBe(400);
    expect((await put("x".repeat(201))).status).toBe(400);
    expect((await put("line\nbreak")).status).toBe(400);
    expect((await su.call(settingsPUT, "PUT", "/api/admin/settings", { body: { key: "other", value: "x" } })).status).toBe(400);
    expect((await put("  Maintenance tonight  ")).json.announcement).toBe("Maintenance tonight");
    expect(await getAdminRepo().getSetting("announcement")).toBe("Maintenance tonight");
    expect((await put("")).json.announcement).toBeNull();
    const audit = (await su.call(auditGET, "GET", "/api/admin/audit")).json.items;
    expect(audit.filter((a: { action: string }) => a.action === "admin.setting_set").length).toBeGreaterThanOrEqual(2);
  });

  it("erasure requires the typed confirmation, validates ids, deletes only that user, and is audited", async () => {
    const victim = await as("member");
    const other = await as("moderator");
    for (const c of [victim, other]) {
      expect((await c.call(eventsPOST, "POST", "/api/events", { body: { clientEventId: randomUUID(), movieId: 2, type: "click", surface: "t" } })).status).toBeLessThan(300);
    }
    const su = await as("super_admin");
    const del = (body: unknown) => su.call(usersDELETE, "DELETE", "/api/admin/users", { body });
    expect((await del({ userId: "dev-member" })).status).toBe(400);
    expect((await del({ userId: "dev-member", confirm: "erase" })).status).toBe(400);
    expect((await del({ userId: "../../etc", confirm: "ERASE" })).status).toBe(400);
    const r = await del({ userId: "dev-member", confirm: "ERASE" });
    expect(r.status).toBe(200);
    expect(r.json.deleted.user_events).toBeGreaterThanOrEqual(1);
    const exp = (c: Client) => c.call(exportGET, "GET", "/api/me/export");
    expect((await exp(victim)).json.events).toEqual([]);
    expect((await exp(other)).json.events.length).toBeGreaterThanOrEqual(1);
    const audit = (await su.call(auditGET, "GET", "/api/admin/audit")).json.items;
    expect(audit.some((a: { action: string; target_id: string }) => a.action === "admin.user_data_erase" && a.target_id === "dev-member")).toBe(true);
  });

  it("privacy requests record user exports and clears with hashed subjects only", async () => {
    const u = await as("member");
    await u.call(exportGET, "GET", "/api/me/export");
    expect((await u.call(clearDELETE, "DELETE", "/api/me/history")).status).toBe(200);
    const su = await as("super_admin");
    const p = (await get(su, "privacy")).json;
    const kinds = p.requests.map((r: { kind: string }) => r.kind);
    expect(kinds).toEqual(expect.arrayContaining(["export", "clear_history"]));
    expect(JSON.stringify(p)).not.toContain("dev-member");
    expect(p.requests.every((r: { subject_hash: string }) => /^[0-9a-f]{16}$/.test(r.subject_hash))).toBe(true);
  });
});
