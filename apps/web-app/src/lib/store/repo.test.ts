import { describe, expect, it } from "vitest";
import { openDb } from "./local-store";
import { createRepo } from "./repo";

const repo = () => createRepo(openDb(":memory:"));

describe("guest -> user merge (transactional, idempotent)", () => {
  it("moves events, watchlist, feedback and keeps the newer rating; second call is a no-op", () => {
    const r = repo();
    const g = "g:guest-1";
    const u = "u:user-1";
    r.recordEvent(g, { movieId: 1, type: "click", clientEventId: "e1" });
    r.recordEvent(g, { movieId: 2, type: "like", clientEventId: "e2" });
    r.addWatchlist(g, 1);
    r.addWatchlist(u, 1); // already on the user's list -> must not duplicate
    r.setRating(g, 5, 2);
    r.setRating(u, 5, 4.5);
    r.setFeedback(g, 3, "not_interested");
    const first = r.mergeGuest(g, u);
    expect(first).toMatchObject({ alreadyMerged: false, eventsMoved: 2 });
    expect(r.eventCount(u)).toBe(2);
    expect(r.eventCount(g)).toBe(0);
    expect(r.watchlist(u)).toHaveLength(1);
    expect(r.getFeedback(u, 3)).toBe("not_interested");
    expect(r.getRating(u, 5)).toBeDefined();
    const second = r.mergeGuest(g, u);
    expect(second.alreadyMerged).toBe(true);
    expect(r.eventCount(u)).toBe(2);
  });

  it("rating conflict resolves to the most recently updated value", async () => {
    const r = repo();
    r.setRating("u:a", 9, 1.5);
    await new Promise((res) => setTimeout(res, 1100));
    r.setRating("g:a", 9, 4.5);
    r.mergeGuest("g:a", "u:a");
    expect(r.getRating("u:a", 9)).toBe(4.5);
  });
});

describe("undo of explicit feedback", () => {
  it("removes the like/not_interested events so the ranker stops excluding the title", () => {
    const r = repo();
    r.setFeedback("g:u", 7, "not_interested");
    r.recordEvent("g:u", { movieId: 7, type: "not_interested", clientEventId: "n1" });
    r.recordEvent("g:u", { movieId: 7, type: "click", clientEventId: "c1" });
    r.clearFeedback("g:u", 7);
    expect(r.getFeedback("g:u", 7)).toBeNull();
    expect(r.rankEvents("g:u").map((e) => e.weight)).toEqual([1]); // only the click remains
  });
});

describe("rate limiter and role guard", () => {
  it("counts per window and blocks past the limit", () => {
    const r = repo();
    const results = Array.from({ length: 5 }, () => r.hit("k", 3, 60).allowed);
    expect(results).toEqual([true, true, true, false, false]);
    expect(r.hit("other", 3, 60).allowed).toBe(true);
  });

  it("refuses to remove the last super_admin", () => {
    const r = repo();
    r.grantRole("a", "super_admin", "x");
    expect(() => r.revokeRole("a", "super_admin")).toThrow(/last super_admin/);
    r.grantRole("b", "super_admin", "x");
    expect(() => r.revokeRole("a", "super_admin")).not.toThrow();
  });

  it("enforces the rating range at the database level", () => {
    const r = repo();
    expect(() => r.setRating("g:x", 1, 7)).toThrow();
  });
});
