import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { Client } from "./harness";
import { GET as sessionGET } from "@/app/api/session/route";
import { POST as eventsPOST } from "@/app/api/events/route";
import { GET as watchlistGET, POST as watchlistPOST } from "@/app/api/watchlist/route";
import { GET as watchedGET, POST as watchedPOST } from "@/app/api/watched/route";
import { PUT as ratingPUT, DELETE as ratingDELETE } from "@/app/api/ratings/[id]/route";
import { PUT as feedbackPUT } from "@/app/api/feedback/[id]/route";
import { GET as movieGET } from "@/app/api/movies/[id]/route";
import { GET as searchGET } from "@/app/api/search/route";
import { GET as adminOverviewGET } from "@/app/api/admin/overview/route";
import { POST as devLoginPOST } from "@/app/api/dev/login/route";
import { getDevCatalog } from "@/lib/catalog/dev-catalog";

// The mini fixture has film 8 without a TMDB id. To cover the ambiguous case too, film 7 is reported as ambiguous by a wrapped catalogue.
vi.mock("@/lib/catalog/dev-catalog", async (orig) => {
  const real = await orig<typeof import("@/lib/catalog/dev-catalog")>();
  const wrap = (cat: ReturnType<typeof real.getCatalog>) => ({ ...cat, get: (id: number) => { const m = cat.get(id); return m && id === 7 ? { ...m, syncStatus: "ambiguous_tmdb_link" as const } : m; } });
  return { ...real, getCatalog: () => wrap(real.getCatalog()), getDevCatalog: () => { const d = real.getDevCatalog(); return { ...d, adapter: wrap(d.adapter) }; } };
});

/** Fixture ids without a stable database identity: 8 has no TMDB link; 7 is reported ambiguous (the real-catalogue counts are asserted in mapping.test.ts). */
const UNMAPPED = [8, 7];
const LINKED = 1;

async function guest() {
  const c = new Client();
  c.csrf = (await c.call(sessionGET, "GET", "/api/session")).json.csrfToken;
  return c;
}

describe("titles without a stable database identity (ADR-035)", () => {
  it("are still browsable: detail and search work and expose their sync status", async () => {
    const c = await guest();
    const d = await c.call(movieGET, "GET", "/api/movies/8", { params: { id: "8" } });
    expect(d.status).toBe(200);
    expect(JSON.stringify(d.json)).toContain("no_tmdb_link");
    const a = await c.call(movieGET, "GET", "/api/movies/7", { params: { id: "7" } });
    expect(JSON.stringify(a.json)).toContain("ambiguous_tmdb_link");
    expect((await c.call(searchGET, "GET", "/api/search?q=Fixture")).status).toBe(200);
  });

  it("refuse every write with 409 title_not_saveable and a human-readable message", async () => {
    const c = await guest();
    for (const id of UNMAPPED) {
      const calls = [
        await c.call(watchlistPOST, "POST", "/api/watchlist", { body: { movieId: id } }),
        await c.call(watchedPOST, "POST", "/api/watched", { body: { movieId: id } }),
        await c.call(ratingPUT, "PUT", `/api/ratings/${id}`, { params: { id: String(id) }, body: { rating: 4 } }),
        await c.call(feedbackPUT, "PUT", `/api/feedback/${id}`, { params: { id: String(id) }, body: { state: "like" } }),
        await c.call(eventsPOST, "POST", "/api/events", { body: { clientEventId: randomUUID(), movieId: id, type: "click", surface: "test" } }),
      ];
      for (const r of calls) {
        expect(r.status).toBe(409);
        expect(r.json.error.code).toBe("title_not_saveable");
        expect(r.json.error.message).toMatch(/can't be saved/);
      }
    }
  });

  it("leave no trace: lists stay empty and linked titles still save normally", async () => {
    const c = await guest();
    await c.call(watchlistPOST, "POST", "/api/watchlist", { body: { movieId: 8 } });
    expect((await c.call(watchlistGET, "GET", "/api/watchlist")).json.items).toEqual([]);
    expect((await c.call(watchedGET, "GET", "/api/watched")).json.items).toEqual([]);
    expect((await c.call(watchlistPOST, "POST", "/api/watchlist", { body: { movieId: LINKED } })).status).toBe(200);
    expect((await c.call(watchlistGET, "GET", "/api/watchlist")).json.items).toHaveLength(1);
  });

  it("unknown ids still answer 404 (distinct from unsaveable), and clearing a rating on an unsaveable title is harmless", async () => {
    const c = await guest();
    expect((await c.call(watchlistPOST, "POST", "/api/watchlist", { body: { movieId: 99999999 } })).status).toBe(404);
    expect((await c.call(ratingDELETE, "DELETE", "/api/ratings/8", { params: { id: "8" } })).status).toBeLessThan(500);
  });

  it("the fixture catalogue reports its mapping counts", () => {
    const m = getDevCatalog().mapping;
    expect([m.total, m.linked, m.unmapped, m.noTmdbLink, m.ambiguousTmdbLink]).toEqual([8, 7, 1, 1, 0]);
  });

  it("admin diagnostic shows counts and the unmapped list; members cannot read it", async () => {
    const member = await guest();
    await member.call(devLoginPOST, "POST", "/api/dev/login", { body: { persona: "member" } });
    expect((await member.call(adminOverviewGET, "GET", "/api/admin/overview")).status).toBe(403);
    const su = await guest();
    await su.call(devLoginPOST, "POST", "/api/dev/login", { body: { persona: "super_admin" } });
    const o = (await su.call(adminOverviewGET, "GET", "/api/admin/overview")).json;
    expect(o.catalogueMapping).toMatchObject({ total: 8, linked: 7, unmapped: 1, noTmdbLink: 1, ambiguousTmdbLink: 0 });
    expect(o.catalogueMapping.unmappedTitles.map((t: { id: number }) => t.id)).toEqual([8]);
  });
});
