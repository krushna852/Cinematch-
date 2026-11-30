import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { DataPort } from "@/lib/store/ports";
import { GUESTS, USERS } from "./pglite-backend";

/**
 * Backend-independent contract for the server data layer. The synchronous SQLite repositories define the reference
 * behaviour; every other backend (the InsForge adapter over SQL functions) must produce the same observable results.
 * Subjects use real UUIDs so both backends can run the same cases.
 */
export interface ContractBackend {
  port: DataPort;
  /** Brings the backend back to an empty state with the contract's users and movies (MovieLens ids 1..12) in place. */
  reset(): Promise<void>;
  close(): Promise<void>;
}

const U1 = `u:${USERS.a}`;
const U2 = `u:${USERS.b}`;
const U3 = `u:${USERS.c}`;
const G1 = `g:${GUESTS.a}`;
const G2 = `g:${GUESTS.b}`;
const ev = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function defineRepoContract(label: string, make: () => Promise<ContractBackend>) {
  describe(`data layer contract: ${label}`, () => {
    let be: ContractBackend;
    let p: DataPort;
    beforeAll(async () => {
      be = await make();
    }, 180_000);
    afterAll(async () => {
      await be?.close();
    });
    beforeEach(async () => {
      await be.reset();
      p = be.port;
    });

    it("events are idempotent per owner and a different owner may reuse a client id", async () => {
      expect(await p.recordEvent(G1, { movieId: 1, type: "click", clientEventId: ev(1) })).toEqual({ inserted: true });
      expect(await p.recordEvent(G1, { movieId: 1, type: "click", clientEventId: ev(1) })).toEqual({ inserted: false });
      expect(await p.recordEvent(G2, { movieId: 1, type: "click", clientEventId: ev(1) })).toEqual({ inserted: true });
      expect(await p.recordEvent(U1, { movieId: 1, type: "click", clientEventId: ev(1) })).toEqual({ inserted: true });
      expect(await p.eventCount(G1)).toBe(1);
      expect(await p.eventCount(U1)).toBe(1);
    });

    it("rankEvents returns weighted events oldest first, drops zero weights, and respects the limit", async () => {
      await p.recordEvent(U1, { movieId: 1, type: "click", clientEventId: ev(1) });
      await p.recordEvent(U1, { movieId: 2, type: "like", clientEventId: ev(2) });
      await p.recordEvent(U1, { movieId: 3, type: "rate", value: 5, clientEventId: ev(3) });
      await p.recordEvent(U1, { movieId: 4, type: "not_interested", clientEventId: ev(4) });
      const events = await p.rankEvents(U1);
      expect(events.map((e) => e.movieId).sort()).toEqual([1, 2, 3, 4]);
      expect(events.find((e) => e.movieId === 4)!.weight).toBeLessThan(0);
      expect(events.find((e) => e.movieId === 3)!.weight).toBeGreaterThan(events.find((e) => e.movieId === 1)!.weight);
      expect(events.every((e) => e.weight !== 0)).toBe(true);
      expect(events.every((e, i) => i === 0 || events[i - 1].ts <= e.ts)).toBe(true);
      expect(await p.rankEvents(U1, 2)).toHaveLength(2);
      expect(await p.rankEvents(U2)).toEqual([]);
    });

    it("watchlist is idempotent, ordered newest first and private to its owner", async () => {
      await p.addWatchlist(U1, 1);
      await p.addWatchlist(U1, 1);
      await p.addWatchlist(U1, 2);
      await p.addWatchlist(G1, 3);
      expect((await p.watchlist(U1)).map((w) => w.movieId).sort()).toEqual([1, 2]);
      expect(await p.inWatchlist(U1, 1)).toBe(true);
      expect(await p.inWatchlist(U2, 1)).toBe(false);
      expect(await p.inWatchlist(G1, 3)).toBe(true);
      await p.removeWatchlist(U1, 1);
      expect(await p.inWatchlist(U1, 1)).toBe(false);
      expect(await p.watchlist(U1)).toHaveLength(1);
      expect(await p.watchlist(G1)).toHaveLength(1);
    });

    it("ratings upsert, read back, list newest first, delete, and reject out-of-range values", async () => {
      await p.setRating(U1, 1, 3);
      await p.setRating(U1, 1, 4.5);
      await p.setRating(U1, 2, 2);
      expect(await p.getRating(U1, 1)).toBe(4.5);
      expect(await p.getRating(U1, 9)).toBeNull();
      expect(await p.getRating(U2, 1)).toBeNull();
      expect((await p.ratings(U1)).map((r) => [r.movieId, r.rating]).sort()).toEqual([[1, 4.5], [2, 2]]);
      await p.deleteRating(U1, 1);
      expect(await p.getRating(U1, 1)).toBeNull();
      await expect(p.setRating(U1, 3, 7)).rejects.toThrow();
      await expect(p.setRating(U1, 3, 0)).rejects.toThrow();
    });

    it("feedback sets, replaces, lists hidden ids, and undo removes the stored state and its events", async () => {
      await p.setFeedback(G1, 7, "not_interested");
      await p.recordEvent(G1, { movieId: 7, type: "not_interested", clientEventId: ev(1) });
      await p.recordEvent(G1, { movieId: 7, type: "click", clientEventId: ev(2) });
      expect(await p.getFeedback(G1, 7)).toBe("not_interested");
      expect(await p.hiddenIds(G1)).toEqual([7]);
      await p.setFeedback(G1, 8, "like");
      expect(await p.hiddenIds(G1)).toEqual([7]); // a like is not hidden
      await p.clearFeedback(G1, 7);
      expect(await p.getFeedback(G1, 7)).toBeNull();
      expect(await p.hiddenIds(G1)).toEqual([]);
      expect((await p.rankEvents(G1)).map((e) => e.weight)).toEqual([1]); // only the click remains
      expect(await p.getFeedback(G2, 8)).toBeNull();
    });

    it("watched marks are idempotent, listed newest first, and feed watchedIds", async () => {
      await p.markWatched(U1, 1);
      await p.markWatched(U1, 1);
      await p.markWatched(U1, 2);
      expect((await p.watchedIds(U1)).sort()).toEqual([1, 2]);
      expect((await p.watched(U1)).map((w) => w.movieId).sort()).toEqual([1, 2]);
      await p.unmarkWatched(U1, 1);
      expect(await p.watchedIds(U1)).toEqual([2]);
      expect(await p.watchedIds(U2)).toEqual([]);
    });

    it("clearHistory removes every kind of behavioural data for that subject only", async () => {
      for (const s of [U1, U2]) {
        await p.recordEvent(s, { movieId: 1, type: "click", clientEventId: ev(1) });
        await p.addWatchlist(s, 1);
        await p.setRating(s, 1, 4);
        await p.setFeedback(s, 2, "like");
        await p.markWatched(s, 3);
      }
      await p.clearHistory(U1);
      expect(await p.eventCount(U1)).toBe(0);
      expect(await p.watchlist(U1)).toEqual([]);
      expect(await p.ratings(U1)).toEqual([]);
      expect(await p.getFeedback(U1, 2)).toBeNull();
      expect(await p.watched(U1)).toEqual([]);
      expect(await p.eventCount(U2)).toBe(1);
      expect(await p.watchlist(U2)).toHaveLength(1);
      expect(await p.ratings(U2)).toHaveLength(1);
    });

    it("guest -> user merge moves data once, keeps the user's own rows, and a second call is a no-op", async () => {
      await p.recordEvent(G1, { movieId: 1, type: "click", clientEventId: ev(1) });
      await p.recordEvent(G1, { movieId: 2, type: "like", clientEventId: ev(2) });
      await p.addWatchlist(G1, 1);
      await p.addWatchlist(U1, 1); // already on the user's list: must not duplicate
      await p.setRating(G1, 5, 2);
      await p.setRating(U1, 5, 4.5); // the user's rating is newer or equal: it must survive
      await p.setFeedback(G1, 3, "not_interested");
      await p.markWatched(G1, 4);
      const first = await p.mergeGuest(G1, U1);
      expect(first).toMatchObject({ alreadyMerged: false, eventsMoved: 2 });
      expect(await p.eventCount(U1)).toBe(2);
      expect(await p.eventCount(G1)).toBe(0);
      expect(await p.watchlist(U1)).toHaveLength(1);
      expect(await p.getFeedback(U1, 3)).toBe("not_interested");
      expect(await p.watchedIds(U1)).toEqual([4]);
      expect(await p.watchlist(G1)).toEqual([]);
      const second = await p.mergeGuest(G1, U1);
      expect(second.alreadyMerged).toBe(true);
      expect(await p.eventCount(U1)).toBe(2);
    });

    it("merge resolves a rating conflict to the most recently updated value", async () => {
      await p.setRating(U1, 9, 1.5);
      await sleep(1100);
      await p.setRating(G1, 9, 4.5);
      await p.mergeGuest(G1, U1);
      expect(await p.getRating(U1, 9)).toBe(4.5);
    });

    it("audit entries are appended with details and listed newest first", async () => {
      await p.audit(U1, "test.first", { type: "movie", id: "1" }, { a: 1 }, ev(10));
      await p.audit(U1, "test.second", undefined, undefined, undefined);
      const logs = await p.auditLogs(10);
      expect(logs.map((l) => l.action)).toEqual(["test.second", "test.first"]);
      expect(logs[1]).toMatchObject({ target_type: "movie", target_id: "1" });
      expect(JSON.parse(logs[1].detail as string)).toEqual({ a: 1 });
      expect(logs[0].detail).toBeNull();
      expect((await p.auditLogs(1)).length).toBe(1);
    });

    it("the fixed-window limiter allows up to the limit, then blocks, per key", async () => {
      const results: boolean[] = [];
      for (let i = 0; i < 5; i++) results.push((await p.hit("k", 3, 60)).allowed);
      expect(results).toEqual([true, true, true, false, false]);
      expect((await p.hit("other", 3, 60)).allowed).toBe(true);
      const blocked = await p.hit("k", 3, 60);
      expect(blocked.remaining).toBe(0);
      expect(blocked.retryAfter).toBeGreaterThan(0);
      expect(blocked.retryAfter).toBeLessThanOrEqual(60);
    });

    it("roles: grant is idempotent, revoke works, and the last super_admin cannot be removed", async () => {
      await p.grantRole(USERS.a, "super_admin", USERS.b);
      await p.grantRole(USERS.a, "super_admin", USERS.b);
      await p.grantRole(USERS.a, "analyst", USERS.b);
      expect((await p.adminRoles(USERS.a)).sort()).toEqual(["analyst", "super_admin"]);
      expect((await p.allRoles()).filter((r) => r.user_id === USERS.a)).toHaveLength(2);
      await expect(p.revokeRole(USERS.a, "super_admin")).rejects.toThrow(/last super_admin/);
      await p.grantRole(USERS.b, "super_admin", USERS.a);
      await expect(p.revokeRole(USERS.a, "super_admin")).resolves.toBeUndefined();
      expect(await p.adminRoles(USERS.a)).toEqual(["analyst"]);
      expect(await p.adminRoles(USERS.c)).toEqual([]);
    });

    it("sessions: create, read, revoke one, and revoke every session of the same user", async () => {
      const h = (n: number) => String(n).repeat(64).slice(0, 64);
      await p.sessionCreate(h(1), USERS.a, 3600);
      await p.sessionCreate(h(2), USERS.a, 3600);
      await p.sessionCreate(h(3), USERS.b, 3600);
      const s = await p.sessionGet(h(1));
      expect(s).toMatchObject({ userId: USERS.a, revokedAt: null });
      expect(s!.expiresAt).toBeGreaterThan(Math.floor(Date.now() / 1000) + 3000);
      expect(await p.sessionGet(h(9))).toBeNull();
      await p.sessionRevoke(h(1), false);
      expect((await p.sessionGet(h(1)))!.revokedAt).not.toBeNull();
      expect((await p.sessionGet(h(2)))!.revokedAt).toBeNull();
      await p.sessionRevoke(h(2), true);
      expect((await p.sessionGet(h(2)))!.revokedAt).not.toBeNull();
      expect((await p.sessionGet(h(3)))!.revokedAt).toBeNull(); // another user is untouched
    });

    it("feature flags and settings round-trip, overwrite, and clear", async () => {
      expect(await p.flagOverrides()).toEqual({});
      await p.setFlag("feed_mmr", false, U1);
      await p.setFlag("feed_exploration", true, U1);
      await p.setFlag("feed_mmr", true, U1);
      expect(await p.flagOverrides()).toEqual({ feed_mmr: true, feed_exploration: true });
      expect((await p.flagRows()).map((r) => r.key).sort()).toEqual(["feed_exploration", "feed_mmr"]);
      expect(await p.getSetting("announcement")).toBeNull();
      await p.setSetting("announcement", "Hello", U1);
      expect(await p.getSetting("announcement")).toBe("Hello");
      await p.setSetting("announcement", "Changed", U1);
      expect(await p.getSetting("announcement")).toBe("Changed");
      await p.setSetting("announcement", "", U1);
      expect(await p.getSetting("announcement")).toBeNull();
    });

    it("privacy requests store only a hash of the subject", async () => {
      await p.recordPrivacyRequest(U1, "export", U1);
      await p.recordPrivacyRequest(U1, "clear_history", U1);
      await p.recordPrivacyRequest(U2, "export", U2);
      const rows = await p.privacyRequests(10);
      expect(rows).toHaveLength(3);
      expect(JSON.stringify(rows)).not.toContain(USERS.a);
      expect(rows[0].subject_hash).toMatch(/^[0-9a-f]{16}$/);
      expect((await p.privacyCounts()).sort((a, b) => a.kind.localeCompare(b.kind))).toEqual([
        { kind: "clear_history", n: 1 },
        { kind: "export", n: 2 },
      ]);
    });

    it("eraseSubject deletes only that subject's data and reports per-table counts", async () => {
      await p.recordEvent(U1, { movieId: 1, type: "click", clientEventId: ev(1) });
      await p.addWatchlist(U1, 1);
      await p.setRating(U1, 1, 3);
      await p.setFeedback(U1, 2, "like");
      await p.markWatched(U1, 3);
      await p.recordEvent(U2, { movieId: 1, type: "click", clientEventId: ev(2) });
      const deleted = await p.eraseSubject(U1);
      expect(deleted).toEqual({ user_events: 1, watchlist_items: 1, movie_ratings: 1, movie_feedback: 1, watched_movies: 1 });
      expect(await p.eventCount(U1)).toBe(0);
      expect(await p.eventCount(U2)).toBe(1);
    });

    it("watchlist, watched and rating writes are order-independent when an operation time is supplied", async () => {
      // add (t=200) arrives first, then a LATE remove (t=100): the remove must change nothing
      expect(await p.addWatchlist(U1, 1, 200)).toBe(true);
      expect(await p.removeWatchlist(U1, 1, 100)).toBe(false);
      expect(await p.inWatchlist(U1, 1)).toBe(true);
      // remove (t=300) arrives, then a LATE add (t=250): it must not bring the item back
      expect(await p.removeWatchlist(U1, 1, 300)).toBe(true);
      expect(await p.addWatchlist(U1, 1, 250)).toBe(false);
      expect(await p.inWatchlist(U1, 1)).toBe(false);

      expect(await p.markWatched(U1, 2, 200)).toBe(true);
      expect(await p.unmarkWatched(U1, 2, 100)).toBe(false);
      expect((await p.watched(U1)).map((w) => w.movieId)).toEqual([2]);
      expect(await p.unmarkWatched(U1, 2, 300)).toBe(true);
      expect(await p.markWatched(U1, 2, 299)).toBe(false);
      expect(await p.watched(U1)).toEqual([]);

      expect(await p.setRating(U1, 3, 4, 200)).toBe(true);
      expect(await p.deleteRating(U1, 3, 100)).toBe(false);
      expect(await p.getRating(U1, 3)).toBe(4);
      expect(await p.setRating(U1, 3, 2, 150)).toBe(false); // an older rating must not overwrite a newer one
      expect(await p.getRating(U1, 3)).toBe(4);
      expect(await p.deleteRating(U1, 3, 300)).toBe(true);
      expect(await p.getRating(U1, 3)).toBeNull();
    });

    it("operation times are tracked per owner, per kind and per movie, and calls without one always apply", async () => {
      expect(await p.addWatchlist(U1, 1, 1000)).toBe(true);
      expect(await p.setRating(U1, 1, 3, 10)).toBe(true); // another kind, same movie: not blocked by the watchlist time
      expect(await p.addWatchlist(U1, 2, 10)).toBe(true); // another movie
      expect(await p.addWatchlist(U2, 1, 10)).toBe(true); // another owner
      expect(await p.removeWatchlist(U1, 1)).toBe(true); // no time: applies, and does not advance the stored time
      expect(await p.addWatchlist(U1, 1, 999)).toBe(false); // still older than the stored 1000
    });

    it("exportSubject returns exactly the subject's own rows with MovieLens ids and no internal identifiers", async () => {
      await p.recordEvent(U1, { movieId: 1, type: "click", surface: "feed", clientEventId: ev(1) });
      await p.recordEvent(U2, { movieId: 2, type: "click", clientEventId: ev(2) });
      await p.addWatchlist(U1, 3);
      await p.setRating(U1, 4, 3.5);
      await p.setFeedback(U1, 5, "like");
      await p.markWatched(U1, 6);
      await p.addWatchlist(U2, 7);
      const x = await p.exportSubject(U1);
      expect(Object.keys(x).sort()).toEqual(["events", "feedback", "ratings", "watched", "watchlist"]);
      expect(x.events).toHaveLength(1);
      expect(x.events[0]).toMatchObject({ movie_id: 1, event_type: "click", surface: "feed" });
      expect(Object.keys(x.events[0]!).sort()).toEqual(["event_type", "movie_id", "occurred_at", "surface", "value"]);
      expect(x.watchlist.map((r) => r.movie_id)).toEqual([3]);
      expect(x.ratings.map((r) => [r.movie_id, r.rating])).toEqual([[4, 3.5]]);
      expect(x.feedback.map((r) => [r.movie_id, r.state])).toEqual([[5, "like"]]);
      expect(x.watched.map((r) => r.movie_id)).toEqual([6]);
      expect(JSON.stringify(x)).not.toContain(USERS.a); // the subject id is not in its own export
      const empty = await p.exportSubject(G1);
      expect(Object.values(empty).every((v) => v.length === 0)).toBe(true);
    });

    it("purgeExpired removes idle guests with their data and stale sessions, and never touches users or recent guests", async () => {
      const DAY = 86400;
      const t0 = Math.floor(Date.now() / 1000);
      await p.recordEvent(G1, { movieId: 1, type: "click", clientEventId: ev(1) });
      await p.addWatchlist(G1, 1);
      await p.setFeedback(G1, 2, "like", 5);
      await p.recordEvent(U1, { movieId: 1, type: "click", clientEventId: ev(2) });
      await p.addWatchlist(U1, 1);
      await p.sessionCreate("a".repeat(64), USERS.a, 3600);
      const policy = { guestIdleDays: 180, sessionGraceDays: 7, rateLimitSeconds: 7200 };
      // nothing is old yet
      expect(await p.purgeExpired(policy, t0 + DAY)).toEqual({ guests: 0, sessions: 0, rate_limits: 0 });
      expect(await p.eventCount(G1)).toBe(1);
      // 200 days later: the idle guest and the long-expired session go; the signed-in user's data stays
      expect(await p.purgeExpired(policy, t0 + 200 * DAY)).toEqual({ guests: 1, sessions: 1, rate_limits: 0 });
      expect(await p.eventCount(G1)).toBe(0);
      expect(await p.watchlist(G1)).toEqual([]);
      expect(await p.getFeedback(G1, 2)).toBeNull();
      expect(await p.eventCount(U1)).toBe(1);
      expect((await p.watchlist(U1)).length).toBe(1);
      expect(await p.sessionGet("a".repeat(64))).toBeNull();
      // a second run is a no-op
      expect(await p.purgeExpired(policy, t0 + 200 * DAY)).toEqual({ guests: 0, sessions: 0, rate_limits: 0 });
    });

    it("purgeExpired refuses retention windows below the safety floors", async () => {
      await expect(p.purgeExpired({ guestIdleDays: 1, sessionGraceDays: 7, rateLimitSeconds: 7200 })).rejects.toThrow();
      await expect(p.purgeExpired({ guestIdleDays: 180, sessionGraceDays: 0, rateLimitSeconds: 7200 })).rejects.toThrow();
      await expect(p.purgeExpired({ guestIdleDays: 180, sessionGraceDays: 7, rateLimitSeconds: 10 })).rejects.toThrow();
    });

    it("analytics aggregates, user summary, table counts, stats and ping reflect the data", async () => {
      await p.recordEvent(U1, { movieId: 1, type: "click", surface: "feed", clientEventId: ev(1) });
      await p.recordEvent(U1, { movieId: 2, type: "click", surface: "feed", clientEventId: ev(2) });
      await p.recordEvent(U2, { movieId: 1, type: "like", surface: "details", clientEventId: ev(3) });
      await p.recordEvent(G1, { movieId: 1, type: "search_click", surface: "search", clientEventId: ev(4) });
      const byType = await p.eventsByType(86400);
      expect(byType.find((r) => r.type === "click")).toEqual({ type: "click", n: 2, subjects: 1 });
      expect(byType.find((r) => r.type === "like")).toEqual({ type: "like", n: 1, subjects: 1 });
      expect((await p.eventsByDay(2)).reduce((a, r) => a + r.n, 0)).toBe(4);
      expect((await p.eventsBySurface(86400)).find((r) => r.surface === "feed")!.n).toBe(2);
      expect(await p.eventsBySurface(86400, "search_click")).toEqual([{ surface: "search", n: 1 }]);
      await p.grantRole(USERS.a, "analyst", USERS.b);
      await p.sessionCreate("a".repeat(64), USERS.a, 3600);
      const u = await p.userSummary();
      expect(u).toMatchObject({ guests: 1, mergedGuests: 0, activeSessions: 1, revokedSessions: 0, staffAccounts: 1 });
      expect(u.roleHolders).toEqual([{ role: "analyst", n: 1 }]);
      expect(await p.dbCounts()).toMatchObject({ user_events: 4 });
      expect(await p.stats()).toMatchObject({ events: 4, eventsLast24h: 4, subjects: 3 });
      expect(await p.ping()).toBe(true);
    });

    it("feedback is order-independent: a late, older request is ignored whichever way round they arrive", async () => {
      // hide (t=100) is delayed and arrives after the undo (t=200)
      expect(await p.clearFeedback(G1, 3, 200)).toBe(true);
      expect(await p.setFeedback(G1, 3, "not_interested", 100)).toBe(false);
      expect(await p.getFeedback(G1, 3)).toBeNull();
      expect(await p.hiddenIds(G1)).toEqual([]);
      // undo (t=300) is delayed and arrives after a newer hide (t=400)
      expect(await p.setFeedback(G1, 4, "not_interested", 400)).toBe(true);
      expect(await p.clearFeedback(G1, 4, 300)).toBe(false);
      expect(await p.getFeedback(G1, 4)).toBe("not_interested");
      // the same time twice is not newer
      expect(await p.setFeedback(G1, 5, "like", 500)).toBe(true);
      expect(await p.clearFeedback(G1, 5, 500)).toBe(false);
      expect(await p.getFeedback(G1, 5)).toBe("like");
      // newer wins and is remembered
      expect(await p.clearFeedback(G1, 5, 501)).toBe(true);
      expect(await p.getFeedback(G1, 5)).toBeNull();
    });

    it("operation times are per movie and per owner; requests without a time always apply", async () => {
      expect(await p.setFeedback(G1, 6, "like", 900)).toBe(true);
      expect(await p.setFeedback(G1, 7, "like", 10)).toBe(true); // another movie: unaffected by 900
      expect(await p.setFeedback(G2, 6, "like", 10)).toBe(true); // another owner: unaffected
      expect(await p.setFeedback(U1, 6, "like", 10)).toBe(true);
      expect(await p.setFeedback(G1, 6, "not_interested")).toBe(true); // no time: legacy behaviour
      expect(await p.getFeedback(G1, 6)).toBe("not_interested");
      expect(await p.clearFeedback(G1, 6)).toBe(true);
    });

    it("clearing history forgets operation times so an old client time applies again", async () => {
      await p.setFeedback(G1, 8, "like", 1_000);
      expect(await p.setFeedback(G1, 8, "not_interested", 5)).toBe(false);
      await p.clearHistory(G1);
      expect(await p.setFeedback(G1, 8, "not_interested", 5)).toBe(true);
    });

    it("owners are isolated: one subject never sees another's rows", async () => {
      await p.addWatchlist(U1, 1);
      await p.setRating(U1, 1, 5);
      await p.setFeedback(U1, 1, "like");
      await p.markWatched(U1, 1);
      for (const other of [U2, U3, G1]) {
        expect(await p.watchlist(other)).toEqual([]);
        expect(await p.ratings(other)).toEqual([]);
        expect(await p.getFeedback(other, 1)).toBeNull();
        expect(await p.watchedIds(other)).toEqual([]);
        expect(await p.eventCount(other)).toBe(0);
      }
    });
  });
}
