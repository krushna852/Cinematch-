import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { Client } from "./harness";
import { GET as sessionGET } from "@/app/api/session/route";
import { POST as eventsPOST } from "@/app/api/events/route";
import { GET as watchlistGET, POST as watchlistPOST, DELETE as watchlistDELETE } from "@/app/api/watchlist/route";
import { PUT as ratingPUT } from "@/app/api/ratings/[id]/route";
import { PUT as feedbackPUT, DELETE as feedbackDELETE } from "@/app/api/feedback/[id]/route";
import { GET as feedGET } from "@/app/api/feed/route";
import { GET as searchGET } from "@/app/api/search/route";
import { GET as suggestGET } from "@/app/api/search/suggest/route";
import { GET as movieGET } from "@/app/api/movies/[id]/route";
import { GET as similarGET } from "@/app/api/movies/[id]/similar/route";
import { POST as devLoginPOST } from "@/app/api/dev/login/route";
import { POST as logoutPOST } from "@/app/api/auth/logout/route";
import { GET as meGET } from "@/app/api/me/route";
import { GET as adminOverviewGET } from "@/app/api/admin/overview/route";
import { GET as adminAuditGET } from "@/app/api/admin/audit/route";
import { GET as rolesGET, POST as rolesPOST, DELETE as rolesDELETE } from "@/app/api/admin/roles/route";
import { DELETE as clearHistoryDELETE } from "@/app/api/me/history/route";
import { GET as exportGET } from "@/app/api/me/export/route";

async function guest() {
  const c = new Client();
  const s = await c.call(sessionGET, "GET", "/api/session");
  c.csrf = s.json.csrfToken;
  return c;
}
const ev = (movieId: number, type = "click") => ({ clientEventId: randomUUID(), movieId, type, surface: "test" });

describe("session, CSRF and origin protection", () => {
  it("issues an httpOnly signed guest cookie and a subject-bound CSRF token", async () => {
    const c = new Client();
    const r = await c.call(sessionGET, "GET", "/api/session");
    expect(r.status).toBe(200);
    expect(r.json.kind).toBe("guest");
    expect(r.json.csrfToken).toMatch(/^[\w-]{20,}$/);
    const setCookie = r.headers.getSetCookie().join("\n");
    expect(setCookie).toMatch(/cm_gid=/);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=lax/i);
    // the same cookie returns the same CSRF token (stable per subject)
    const again = await c.call(sessionGET, "GET", "/api/session");
    expect(again.json.csrfToken).toBe(r.json.csrfToken);
  });

  it("rejects writes without a CSRF token, with a wrong token, and from a foreign origin", async () => {
    const c = await guest();
    expect((await c.call(eventsPOST, "POST", "/api/events", { body: ev(1), csrf: null })).status).toBe(403);
    expect((await c.call(eventsPOST, "POST", "/api/events", { body: ev(1), csrf: "x".repeat(43) })).status).toBe(403);
    const bad = await c.call(eventsPOST, "POST", "/api/events", { body: ev(1), origin: "https://evil.example" });
    expect(bad.status).toBe(403);
    expect(bad.json.error.code).toBe("bad_origin");
    expect((await c.call(eventsPOST, "POST", "/api/events", { body: ev(1), origin: null })).status).toBe(403);
  });

  it("rejects a CSRF token minted for another subject (no cross-user replay)", async () => {
    const a = await guest();
    const b = await guest();
    const r = await b.call(eventsPOST, "POST", "/api/events", { body: ev(1), csrf: a.csrf });
    expect(r.status).toBe(403);
  });

  it("replaces a tampered guest cookie instead of trusting it", async () => {
    const c = new Client();
    c.cookies.set("cm_gid", "11111111-1111-4111-8111-111111111111.forgedsignature");
    const r = await c.call(sessionGET, "GET", "/api/session");
    expect(r.headers.getSetCookie().join("\n")).toMatch(/cm_gid=(?!11111111)/);
  });
});

describe("events", () => {
  it("accepts a valid event, treats duplicates as idempotent, validates input", async () => {
    const c = await guest();
    const e = ev(1, "detail_view");
    const first = await c.call(eventsPOST, "POST", "/api/events", { body: e });
    expect(first.status).toBe(202);
    expect(first.json.duplicate).toBe(false);
    const dup = await c.call(eventsPOST, "POST", "/api/events", { body: e });
    expect(dup.status).toBe(202);
    expect(dup.json.duplicate).toBe(true);
    expect((await c.call(eventsPOST, "POST", "/api/events", { body: { ...ev(1), type: "hack" } })).status).toBe(400);
    expect((await c.call(eventsPOST, "POST", "/api/events", { body: { ...ev(1), clientEventId: "nope" } })).status).toBe(400);
    expect((await c.call(eventsPOST, "POST", "/api/events", { body: ev(999) })).status).toBe(404);
    expect((await c.call(eventsPOST, "POST", "/api/events", { body: ev(1, "rate") })).status).toBe(400); // rate needs a value
  });

  it("returns uniform error bodies with a request id and never leaks internals", async () => {
    const c = await guest();
    const r = await c.call(eventsPOST, "POST", "/api/events", { body: "not an object" as unknown });
    expect(r.status).toBe(400);
    expect(r.json.error).toMatchObject({ code: expect.any(String), requestId: expect.any(String) });
    expect(JSON.stringify(r.json)).not.toMatch(/at .*\.ts|node_modules/);
  });

  it("rate limits bursts", async () => {
    const c = await guest();
    let last = 0;
    for (let i = 0; i < 305; i++) last = (await c.call(eventsPOST, "POST", "/api/events", { body: ev(2) })).status;
    expect(last).toBe(429);
  });
});

describe("watchlist, ratings, feedback persistence", () => {
  it("watchlist add / list / remove persists and is idempotent", async () => {
    const c = await guest();
    expect((await c.call(watchlistGET, "GET", "/api/watchlist")).json.items).toHaveLength(0);
    await c.call(watchlistPOST, "POST", "/api/watchlist", { body: { movieId: 3 } });
    await c.call(watchlistPOST, "POST", "/api/watchlist", { body: { movieId: 3 } });
    const list = await c.call(watchlistGET, "GET", "/api/watchlist");
    expect(list.json.items.map((i: { movie: { id: number } }) => i.movie.id)).toEqual([3]);
    await c.call(watchlistDELETE, "DELETE", "/api/watchlist?movieId=3");
    expect((await c.call(watchlistGET, "GET", "/api/watchlist")).json.items).toHaveLength(0);
    expect((await c.call(watchlistPOST, "POST", "/api/watchlist", { body: { movieId: 424242 } })).status).toBe(404);
  });

  it("validates rating steps", async () => {
    const c = await guest();
    expect((await c.call(ratingPUT, "PUT", "/api/ratings/1", { params: { id: "1" }, body: { rating: 4.5 } })).status).toBe(200);
    expect((await c.call(ratingPUT, "PUT", "/api/ratings/1", { params: { id: "1" }, body: { rating: 4.3 } })).status).toBe(400);
    expect((await c.call(ratingPUT, "PUT", "/api/ratings/1", { params: { id: "1" }, body: { rating: 6 } })).status).toBe(400);
    expect((await c.call(ratingPUT, "PUT", "/api/ratings/abc", { params: { id: "abc" }, body: { rating: 4 } })).status).toBe(400);
  });

  it("owner is derived from the cookie only: other guests cannot see my data", async () => {
    const a = await guest();
    const b = await guest();
    await a.call(watchlistPOST, "POST", "/api/watchlist", { body: { movieId: 4 } });
    expect((await b.call(watchlistGET, "GET", "/api/watchlist")).json.items).toHaveLength(0);
    // a body-supplied owner is ignored (strict schema ignores unknown keys; subject comes from cookies)
    await b.call(watchlistPOST, "POST", "/api/watchlist", { body: { movieId: 5, subject: "g:someone-else", userId: "x" } });
    expect((await a.call(watchlistGET, "GET", "/api/watchlist")).json.items.map((i: { movie: { id: number } }) => i.movie.id)).toEqual([4]);
  });
});

describe("personalised feed", () => {
  it("is popularity-based when cold and adapts after real interactions", async () => {
    const c = await guest();
    const cold = await c.call(feedGET, "GET", "/api/feed?limit=5");
    expect(cold.json.personalised).toBe(false);
    expect(cold.json.items.every((i: { reasonCode: string }) => i.reasonCode === "popular")).toBe(true);

    for (const id of [1, 2]) {
      await c.call(eventsPOST, "POST", "/api/events", { body: ev(id, "like") });
    }
    const warm = await c.call(feedGET, "GET", "/api/feed?limit=5");
    expect(warm.json.personalised).toBe(true);
    const ids = warm.json.items.map((i: { movie: { id: number } }) => i.movie.id);
    expect(ids).not.toContain(1);
    expect(ids).not.toContain(2);
    expect(warm.json.items.some((i: { reasonCode: string; sourceMovieId: number | null }) => i.reasonCode === "because_liked" && [1, 2].includes(i.sourceMovieId!))).toBe(true);
    expect(warm.json.items.every((i: { reasonText: string }) => i.reasonText.length > 0)).toBe(true);
  });

  it("never shows a title again after 'not interested', until undone", async () => {
    const c = await guest();
    const top = (await c.call(feedGET, "GET", "/api/feed?limit=3")).json.items[0].movie.id;
    await c.call(feedbackPUT, "PUT", `/api/feedback/${top}`, { params: { id: String(top) }, body: { state: "not_interested" } });
    const after = (await c.call(feedGET, "GET", "/api/feed?limit=8")).json.items.map((i: { movie: { id: number } }) => i.movie.id);
    expect(after).not.toContain(top);
    await c.call(feedbackDELETE, "DELETE", `/api/feedback/${top}`, { params: { id: String(top) } });
    // regression: undo must fully restore the title (the not_interested event is removed too)
    const restored = (await c.call(feedGET, "GET", "/api/feed?limit=8")).json.items.map((i: { movie: { id: number } }) => i.movie.id);
    expect(restored).toContain(top);
  });
});

describe("catalogue endpoints", () => {
  it("search covers the whole catalogue, filters and tolerates typos", async () => {
    const c = new Client();
    const all = await c.call(searchGET, "GET", "/api/search");
    expect(all.json.total).toBe(8);
    const q = await c.call(searchGET, "GET", "/api/search?q=thriller");
    expect(q.json.items.map((m: { title: string }) => m.title).every((t: string) => /thriller/i.test(t))).toBe(true);
    const typo = await c.call(searchGET, "GET", "/api/search?q=romanse");
    expect(typo.json.total).toBeGreaterThan(0);
    const genre = await c.call(searchGET, "GET", "/api/search?genres=Romance&minRating=3.5");
    expect(genre.json.items.map((m: { id: number }) => m.id)).toEqual([3]);
    expect((await c.call(searchGET, "GET", "/api/search?minRating=9")).status).toBe(400);
    expect((await c.call(searchGET, "GET", "/api/search?q=zzzzzzz")).json.total).toBe(0);
  });

  it("suggest requires 2+ characters; movie and similar handle 404/400", async () => {
    const c = new Client();
    expect((await c.call(suggestGET, "GET", "/api/search/suggest?q=a")).status).toBe(400);
    expect((await c.call(suggestGET, "GET", "/api/search/suggest?q=fixture")).json.items.length).toBeGreaterThan(0);
    expect((await c.call(movieGET, "GET", "/api/movies/1", { params: { id: "1" } })).json.movie.title).toBe("Fixture SciFi One");
    expect((await c.call(movieGET, "GET", "/api/movies/999", { params: { id: "999" } })).status).toBe(404);
    expect((await c.call(movieGET, "GET", "/api/movies/x", { params: { id: "x" } })).status).toBe(400);
    const sim = await c.call(similarGET, "GET", "/api/movies/1/similar", { params: { id: "1" } });
    expect(sim.json.items.map((i: { movie: { id: number } }) => i.movie.id)).not.toContain(1);
  });
});

async function login(persona: string, base?: Client) {
  const c = base ?? (await guest());
  const r = await c.call(devLoginPOST, "POST", "/api/dev/login", { body: { persona } });
  expect(r.status).toBe(200);
  const s = await c.call(sessionGET, "GET", "/api/session");
  c.csrf = s.json.csrfToken;
  return c;
}

describe("admin authorisation (server-side)", () => {
  it("unauthenticated -> 401, plain member -> 403 on every admin API", async () => {
    const anon = new Client();
    for (const [fn, path] of [[adminOverviewGET, "/api/admin/overview"], [adminAuditGET, "/api/admin/audit"], [rolesGET, "/api/admin/roles"]] as const) {
      expect((await anon.call(fn, "GET", path)).status).toBe(401);
    }
    const member = await login("member");
    for (const [fn, path] of [[adminOverviewGET, "/api/admin/overview"], [adminAuditGET, "/api/admin/audit"], [rolesGET, "/api/admin/roles"]] as const) {
      expect((await member.call(fn, "GET", path)).status).toBe(403);
    }
  });

  it("enforces per-role permissions: moderator cannot read audit or manage roles", async () => {
    const mod = await login("moderator");
    expect((await mod.call(adminOverviewGET, "GET", "/api/admin/overview")).status).toBe(200);
    expect((await mod.call(adminAuditGET, "GET", "/api/admin/audit")).status).toBe(403);
    expect((await mod.call(rolesPOST, "POST", "/api/admin/roles", { body: { userId: "dev-member", role: "super_admin" } })).status).toBe(403);
    const analyst = await login("analyst");
    expect((await analyst.call(adminAuditGET, "GET", "/api/admin/audit")).status).toBe(200);
    expect((await analyst.call(rolesPOST, "POST", "/api/admin/roles", { body: { userId: "x", role: "analyst" } })).status).toBe(403);
  });

  it("super admin can manage roles; actions are audited; CSRF and last-super-admin are enforced", async () => {
    const su = await login("super_admin");
    expect((await su.call(rolesPOST, "POST", "/api/admin/roles", { body: { userId: "alice", role: "analyst" }, csrf: null })).status).toBe(403);
    expect((await su.call(rolesPOST, "POST", "/api/admin/roles", { body: { userId: "alice", role: "analyst" }, origin: "https://evil.example" })).status).toBe(403);
    expect((await su.call(rolesPOST, "POST", "/api/admin/roles", { body: { userId: "alice", role: "analyst" } })).status).toBe(200);
    expect((await su.call(rolesPOST, "POST", "/api/admin/roles", { body: { userId: "alice", role: "bogus" } })).status).toBe(400);
    const roles = (await su.call(rolesGET, "GET", "/api/admin/roles")).json.items;
    expect(roles.some((r: { user_id: string; role: string }) => r.user_id === "alice" && r.role === "analyst")).toBe(true);
    const audit = (await su.call(adminAuditGET, "GET", "/api/admin/audit")).json.items;
    expect(audit.some((a: { action: string; target_id: string }) => a.action === "admin.role_grant" && a.target_id === "alice")).toBe(true);
    // revoke alice fine; revoking the only super_admin is refused
    expect((await su.call(rolesDELETE, "DELETE", "/api/admin/roles", { body: { userId: "alice", role: "analyst" } })).status).toBe(200);
    const last = await su.call(rolesDELETE, "DELETE", "/api/admin/roles", { body: { userId: "dev-super_admin", role: "super_admin" } });
    expect(last.status).toBe(409);
  });

  it("admin overview contains no fabricated metrics", async () => {
    const su = await login("super_admin");
    const o = (await su.call(adminOverviewGET, "GET", "/api/admin/overview")).json;
    expect(o.posterCoverage.realPosterPct).toBe(0);
    expect(o.posterCoverage.visualCardPct).toBe(100);
    expect(o.unavailable.dau).toMatch(/real traffic/);
  });
});

describe("sessions, logout and guest merge", () => {
  it("logout revokes the session server-side and issues a fresh guest id", async () => {
    const c = await login("member");
    expect((await c.call(meGET, "GET", "/api/me")).status).toBe(200);
    const oldSid = c.cookies.get("cm_sid")!;
    const oldGid = c.cookies.get("cm_gid");
    const out = await c.call(logoutPOST, "POST", "/api/auth/logout");
    expect(out.status).toBe(204);
    expect(c.cookies.get("cm_gid")).not.toBe(oldGid);
    // replaying the OLD session cookie must fail even though the cookie value was valid
    const replay = new Client();
    replay.cookies.set("cm_sid", oldSid);
    expect((await replay.call(meGET, "GET", "/api/me")).status).toBe(401);
    expect((await c.call(meGET, "GET", "/api/me")).status).toBe(401);
  });

  it("logout requires CSRF", async () => {
    const c = await login("member");
    expect((await c.call(logoutPOST, "POST", "/api/auth/logout", { csrf: null })).status).toBe(403);
  });

  it("logout-all revokes every session of the user", async () => {
    const a = await login("member");
    const b = await login("member");
    expect((await a.call(logoutPOST, "POST", "/api/auth/logout?all=1")).status).toBe(204);
    expect((await b.call(meGET, "GET", "/api/me")).status).toBe(401);
  });

  it("guest activity merges into the account on login, exactly once", async () => {
    const g = await guest();
    await g.call(watchlistPOST, "POST", "/api/watchlist", { body: { movieId: 6 } });
    await g.call(ratingPUT, "PUT", "/api/ratings/6", { params: { id: "6" }, body: { rating: 5 } });
    const first = await g.call(devLoginPOST, "POST", "/api/dev/login", { body: { persona: "member" } });
    expect(first.json.merge).toMatchObject({ alreadyMerged: false, watchlistMoved: 1, ratingsMoved: 1 });
    const s = await g.call(sessionGET, "GET", "/api/session");
    g.csrf = s.json.csrfToken;
    expect((await g.call(watchlistGET, "GET", "/api/watchlist")).json.items.map((i: { movie: { id: number } }) => i.movie.id)).toContain(6);
    // already signed in: a repeated login attempts no further merge
    const again = await g.call(devLoginPOST, "POST", "/api/dev/login", { body: { persona: "member" } });
    expect(again.json.merge).toBeNull();
  });

  it("dev-mock login is rejected from a foreign origin", async () => {
    const c = await guest();
    expect((await c.call(devLoginPOST, "POST", "/api/dev/login", { body: { persona: "super_admin" }, origin: "https://evil.example" })).status).toBe(403);
  });
});

describe("privacy controls", () => {
  it("export returns the caller's data; clear removes it", async () => {
    const c = await guest();
    await c.call(watchlistPOST, "POST", "/api/watchlist", { body: { movieId: 7 } });
    const exp = await c.call(exportGET, "GET", "/api/me/export");
    expect(exp.status).toBe(200);
    expect(exp.json.watchlist).toHaveLength(1);
    expect((await c.call(clearHistoryDELETE, "DELETE", "/api/me/history")).json.cleared).toBe(true);
    expect((await c.call(watchlistGET, "GET", "/api/watchlist")).json.items).toHaveLength(0);
  });
});
