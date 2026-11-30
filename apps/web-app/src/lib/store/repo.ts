import "server-only";
import { eventWeight } from "@/lib/ranking/ranker";
import type { RankEvent } from "@/lib/ranking/types";
import { getDb, now, type Db } from "./local-store";

export const EVENT_TYPES = [
  "click",
  "detail_view",
  "trailer_play",
  "like",
  "dislike",
  "not_interested",
  "watchlist_add",
  "watchlist_remove",
  "rate",
  "watched",
  "provider_click",
  "search_click",
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export function createRepo(db: Db = getDb()) {
  /** Guest-owned rows need a guest profile (the schema has a foreign key); signed-in users never get one. */
  const touchGuest = (subject: string) => {
    if (!subject.startsWith("g:")) return;
    const t = now();
    db.prepare("INSERT INTO guest_profiles (guest_id, first_seen, last_seen) VALUES (?, ?, ?) ON CONFLICT(guest_id) DO UPDATE SET last_seen = excluded.last_seen").run(subject, t, t);
  };
  /**
   * Order-independent writes: when the client supplies an operation time, a request older than the last one applied for this
   * (subject, movie) is ignored. The check and the write happen in one synchronous call, so they are atomic.
   */
  const acceptOp = (subject: string, kind: "feedback" | "watchlist" | "watched" | "rating", movieId: number, opTs: number | undefined) => {
    if (opTs === undefined) return true;
    const r = db
      .prepare("INSERT INTO item_ops (subject, kind, movie_id, op_ts) VALUES (?,?,?,?) ON CONFLICT(subject, kind, movie_id) DO UPDATE SET op_ts = excluded.op_ts WHERE excluded.op_ts > item_ops.op_ts")
      .run(subject, kind, movieId, opTs);
    return Number(r.changes) === 1;
  };
  return {
    /** Idempotent: the same (subject, clientEventId) is accepted once and ignored afterwards. */
    recordEvent(subject: string, e: { movieId: number; type: EventType; value?: number; surface?: string; clientEventId: string }) {
      const t = now();
      touchGuest(subject);
      const r = db
        .prepare(
          "INSERT OR IGNORE INTO user_events (subject, movie_id, event_type, value, surface, client_event_id, occurred_at) VALUES (?,?,?,?,?,?,?)",
        )
        .run(subject, e.movieId, e.type, e.value ?? null, e.surface ?? null, e.clientEventId, t);
      return { inserted: Number(r.changes) === 1 };
    },

    /** Events as ranking input. Latest rate/like/feedback per movie wins for explicit signals. */
    rankEvents(subject: string, limit = 200): RankEvent[] {
      const rows = db
        .prepare("SELECT movie_id, event_type, value, occurred_at FROM user_events WHERE subject = ? ORDER BY occurred_at DESC, id DESC LIMIT ?")
        .all(subject, limit) as { movie_id: number; event_type: string; value: number | null; occurred_at: number }[];
      return rows
        .map((r) => ({ movieId: r.movie_id, weight: eventWeight(r.event_type, r.value ?? undefined), ts: r.occurred_at }))
        .filter((e) => e.weight !== 0)
        .reverse();
    },

    eventCount(subject: string): number {
      return Number((db.prepare("SELECT COUNT(*) AS n FROM user_events WHERE subject = ?").get(subject) as { n: number }).n);
    },

    /** Movies the user said "not interested" in (never shown again unless undone). */
    hiddenIds(subject: string): number[] {
      return (db.prepare("SELECT movie_id FROM movie_feedback WHERE subject = ? AND state = 'not_interested'").all(subject) as { movie_id: number }[]).map(
        (r) => r.movie_id,
      );
    },
    watchedIds(subject: string): number[] {
      return (db.prepare("SELECT movie_id FROM watched_movies WHERE subject = ?").all(subject) as { movie_id: number }[]).map((r) => r.movie_id);
    },

    watchlist(subject: string): { movieId: number; addedAt: number }[] {
      return (db.prepare("SELECT movie_id, added_at FROM watchlist_items WHERE subject = ? ORDER BY added_at DESC").all(subject) as { movie_id: number; added_at: number }[]).map(
        (r) => ({ movieId: r.movie_id, addedAt: r.added_at }),
      );
    },
    /** Like the other ordered writes, returns false when a newer operation for this movie was already applied. */
    addWatchlist(subject: string, movieId: number, opTs?: number): boolean {
      touchGuest(subject);
      if (!acceptOp(subject, "watchlist", movieId, opTs)) return false;
      db.prepare("INSERT OR IGNORE INTO watchlist_items (subject, movie_id, added_at) VALUES (?,?,?)").run(subject, movieId, now());
      return true;
    },
    removeWatchlist(subject: string, movieId: number, opTs?: number): boolean {
      if (!acceptOp(subject, "watchlist", movieId, opTs)) return false;
      db.prepare("DELETE FROM watchlist_items WHERE subject = ? AND movie_id = ?").run(subject, movieId);
      return true;
    },
    inWatchlist(subject: string, movieId: number): boolean {
      return !!db.prepare("SELECT 1 FROM watchlist_items WHERE subject = ? AND movie_id = ?").get(subject, movieId);
    },

    setRating(subject: string, movieId: number, rating: number, opTs?: number): boolean {
      touchGuest(subject);
      if (!acceptOp(subject, "rating", movieId, opTs)) return false;
      db.prepare(
        "INSERT INTO movie_ratings (subject, movie_id, rating, updated_at) VALUES (?,?,?,?) ON CONFLICT(subject, movie_id) DO UPDATE SET rating = excluded.rating, updated_at = excluded.updated_at",
      ).run(subject, movieId, rating, now());
      return true;
    },
    deleteRating(subject: string, movieId: number, opTs?: number): boolean {
      if (!acceptOp(subject, "rating", movieId, opTs)) return false;
      db.prepare("DELETE FROM movie_ratings WHERE subject = ? AND movie_id = ?").run(subject, movieId);
      return true;
    },
    getRating(subject: string, movieId: number): number | null {
      const r = db.prepare("SELECT rating FROM movie_ratings WHERE subject = ? AND movie_id = ?").get(subject, movieId) as { rating: number } | undefined;
      return r?.rating ?? null;
    },
    ratings(subject: string) {
      return (db.prepare("SELECT movie_id, rating, updated_at FROM movie_ratings WHERE subject = ? ORDER BY updated_at DESC").all(subject) as { movie_id: number; rating: number; updated_at: number }[]).map(
        (r) => ({ movieId: r.movie_id, rating: r.rating, updatedAt: r.updated_at }),
      );
    },

    /** Returns false when a newer operation for this movie was already applied, so this late request changed nothing. */
    setFeedback(subject: string, movieId: number, state: "like" | "not_interested", opTs?: number): boolean {
      touchGuest(subject);
      if (!acceptOp(subject, "feedback", movieId, opTs)) return false;
      db.prepare(
        "INSERT INTO movie_feedback (subject, movie_id, state, updated_at) VALUES (?,?,?,?) ON CONFLICT(subject, movie_id) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at",
      ).run(subject, movieId, state, now());
      return true;
    },
    /** Undo: drops the stored state AND its like/not_interested/dislike events, otherwise the ranker would keep excluding the title. */
    clearFeedback(subject: string, movieId: number, opTs?: number): boolean {
      if (!acceptOp(subject, "feedback", movieId, opTs)) return false;
      db.prepare("DELETE FROM movie_feedback WHERE subject = ? AND movie_id = ?").run(subject, movieId);
      db.prepare("DELETE FROM user_events WHERE subject = ? AND movie_id = ? AND event_type IN ('like','not_interested','dislike')").run(subject, movieId);
      return true;
    },
    getFeedback(subject: string, movieId: number): "like" | "not_interested" | null {
      const r = db.prepare("SELECT state FROM movie_feedback WHERE subject = ? AND movie_id = ?").get(subject, movieId) as { state: "like" | "not_interested" } | undefined;
      return r?.state ?? null;
    },

    markWatched(subject: string, movieId: number, opTs?: number): boolean {
      touchGuest(subject);
      if (!acceptOp(subject, "watched", movieId, opTs)) return false;
      db.prepare("INSERT OR IGNORE INTO watched_movies (subject, movie_id, watched_at) VALUES (?,?,?)").run(subject, movieId, now());
      return true;
    },
    unmarkWatched(subject: string, movieId: number, opTs?: number): boolean {
      if (!acceptOp(subject, "watched", movieId, opTs)) return false;
      db.prepare("DELETE FROM watched_movies WHERE subject = ? AND movie_id = ?").run(subject, movieId);
      return true;
    },
    watched(subject: string) {
      return (db.prepare("SELECT movie_id, watched_at FROM watched_movies WHERE subject = ? ORDER BY watched_at DESC").all(subject) as { movie_id: number; watched_at: number }[]).map(
        (r) => ({ movieId: r.movie_id, watchedAt: r.watched_at }),
      );
    },

    /** Everything the privacy export returns for one subject (explicit columns; internal ids and client event ids are not exported). */
    exportSubject(subject: string) {
      const rows = (sql: string) => db.prepare(sql).all(subject) as Record<string, unknown>[];
      return {
        events: rows("SELECT movie_id, event_type, value, surface, occurred_at FROM user_events WHERE subject = ? ORDER BY occurred_at, id"),
        watchlist: rows("SELECT movie_id, added_at FROM watchlist_items WHERE subject = ? ORDER BY added_at, movie_id"),
        ratings: rows("SELECT movie_id, rating, updated_at FROM movie_ratings WHERE subject = ? ORDER BY movie_id"),
        feedback: rows("SELECT movie_id, state, updated_at FROM movie_feedback WHERE subject = ? ORDER BY movie_id"),
        watched: rows("SELECT movie_id, watched_at FROM watched_movies WHERE subject = ? ORDER BY watched_at, movie_id"),
      };
    },

    clearHistory(subject: string) {
      for (const t of ["user_events", "watchlist_items", "movie_ratings", "movie_feedback", "watched_movies", "item_ops"]) {
        db.prepare(`DELETE FROM ${t} WHERE subject = ?`).run(subject);
      }
    },

    /**
     * Guest -> user merge, one transaction, idempotent per guest. Ratings keep the newer updated_at.
     * Watchlist/watched/feedback use INSERT OR IGNORE (user's existing rows win).
     */
    mergeGuest(guestSubject: string, userSubject: string) {
      const existing = db.prepare("SELECT * FROM identity_merges WHERE guest_id = ?").get(guestSubject) as
        | { events_moved: number; watchlist_moved: number; ratings_moved: number }
        | undefined;
      if (existing) return { alreadyMerged: true, eventsMoved: existing.events_moved, watchlistMoved: existing.watchlist_moved, ratingsMoved: existing.ratings_moved };
      db.exec("BEGIN IMMEDIATE");
      try {
        const ev = db.prepare("UPDATE OR IGNORE user_events SET subject = ? WHERE subject = ?").run(userSubject, guestSubject);
        const wl = db
          .prepare("INSERT OR IGNORE INTO watchlist_items (subject, movie_id, added_at) SELECT ?, movie_id, added_at FROM watchlist_items WHERE subject = ?")
          .run(userSubject, guestSubject);
        const rt = db
          .prepare(
            `INSERT INTO movie_ratings (subject, movie_id, rating, updated_at) SELECT ?, movie_id, rating, updated_at FROM movie_ratings WHERE subject = ?
             ON CONFLICT(subject, movie_id) DO UPDATE SET rating = excluded.rating, updated_at = excluded.updated_at WHERE excluded.updated_at > movie_ratings.updated_at`,
          )
          .run(userSubject, guestSubject);
        db.prepare("INSERT OR IGNORE INTO watched_movies (subject, movie_id, watched_at) SELECT ?, movie_id, watched_at FROM watched_movies WHERE subject = ?").run(userSubject, guestSubject);
        db.prepare("INSERT OR IGNORE INTO movie_feedback (subject, movie_id, state, updated_at) SELECT ?, movie_id, state, updated_at FROM movie_feedback WHERE subject = ?").run(userSubject, guestSubject);
        for (const t of ["watchlist_items", "movie_ratings", "movie_feedback", "watched_movies"]) db.prepare(`DELETE FROM ${t} WHERE subject = ?`).run(guestSubject);
        db.prepare("DELETE FROM item_ops WHERE subject = ?").run(guestSubject);
        db.prepare("UPDATE guest_profiles SET merged_into = ? WHERE guest_id = ?").run(userSubject, guestSubject);
        db.prepare("INSERT INTO identity_merges (guest_id, user_id, events_moved, watchlist_moved, ratings_moved, created_at) VALUES (?,?,?,?,?,?)").run(
          guestSubject,
          userSubject,
          Number(ev.changes),
          Number(wl.changes),
          Number(rt.changes),
          now(),
        );
        db.exec("COMMIT");
        return { alreadyMerged: false, eventsMoved: Number(ev.changes), watchlistMoved: Number(wl.changes), ratingsMoved: Number(rt.changes) };
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },

    audit(actor: string, action: string, target?: { type?: string; id?: string }, detail?: unknown, requestId?: string) {
      db.prepare("INSERT INTO audit_logs (actor, action, target_type, target_id, detail, request_id, created_at) VALUES (?,?,?,?,?,?,?)").run(
        actor,
        action,
        target?.type ?? null,
        target?.id ?? null,
        detail === undefined ? null : JSON.stringify(detail),
        requestId ?? null,
        now(),
      );
    },
    auditLogs(limit = 100) {
      return db.prepare("SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?").all(limit) as {
        id: number; actor: string; action: string; target_type: string | null; target_id: string | null; detail: string | null; created_at: number;
      }[];
    },

    /** Fixed-window counter. Returns whether the call is allowed and remaining quota. */
    hit(key: string, limit: number, windowSeconds: number) {
      const start = Math.floor(now() / windowSeconds) * windowSeconds;
      db.prepare(
        "INSERT INTO rate_limits (key, window_start, count) VALUES (?,?,1) ON CONFLICT(key, window_start) DO UPDATE SET count = count + 1",
      ).run(key, start);
      const { count } = db.prepare("SELECT count FROM rate_limits WHERE key = ? AND window_start = ?").get(key, start) as { count: number };
      if (Math.random() < 0.01) db.prepare("DELETE FROM rate_limits WHERE window_start < ?").run(now() - 7200);
      return { allowed: count <= limit, remaining: Math.max(0, limit - count), retryAfter: start + windowSeconds - now() };
    },

    stats() {
      const one = (sql: string) => Number((db.prepare(sql).get() as { n: number }).n);
      return {
        events: one("SELECT COUNT(*) AS n FROM user_events"),
        eventsLast24h: one(`SELECT COUNT(*) AS n FROM user_events WHERE occurred_at > ${now() - 86400}`),
        subjects: one("SELECT COUNT(DISTINCT subject) AS n FROM user_events"),
        watchlistItems: one("SELECT COUNT(*) AS n FROM watchlist_items"),
        ratings: one("SELECT COUNT(*) AS n FROM movie_ratings"),
        auditEntries: one("SELECT COUNT(*) AS n FROM audit_logs"),
      };
    },

    /** Cheap liveness probe for health checks. */
    ping(): boolean {
      return db.prepare("SELECT 1 AS ok").get() !== undefined;
    },

    // ---- sessions: callers pass the hex SHA-256 of the session id, never the id itself ----
    sessionCreate(sidHash: string, userId: string, ttlSeconds: number) {
      const t = now();
      db.prepare("INSERT INTO app_sessions (sid_hash, user_id, created_at, expires_at) VALUES (?,?,?,?)").run(sidHash, userId, t, t + ttlSeconds);
    },
    sessionGet(sidHash: string): { userId: string; expiresAt: number; revokedAt: number | null } | null {
      const r = db.prepare("SELECT user_id, expires_at, revoked_at FROM app_sessions WHERE sid_hash = ?").get(sidHash) as
        | { user_id: string; expires_at: number; revoked_at: number | null }
        | undefined;
      return r ? { userId: r.user_id, expiresAt: r.expires_at, revokedAt: r.revoked_at } : null;
    },
    /** Revokes one session, or every active session of the same user when `all` is set. */
    sessionRevoke(sidHash: string, all = false) {
      const row = db.prepare("SELECT user_id FROM app_sessions WHERE sid_hash = ?").get(sidHash) as { user_id: string } | undefined;
      if (all && row) db.prepare("UPDATE app_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL").run(now(), row.user_id);
      else db.prepare("UPDATE app_sessions SET revoked_at = ? WHERE sid_hash = ? AND revoked_at IS NULL").run(now(), sidHash);
    },

    adminRoles(userId: string): string[] {
      return (db.prepare("SELECT role FROM admin_roles WHERE user_id = ?").all(userId) as { role: string }[]).map((r) => r.role);
    },
    grantRole(userId: string, role: string, grantedBy: string) {
      db.prepare("INSERT OR IGNORE INTO admin_roles (user_id, role, granted_by, granted_at) VALUES (?,?,?,?)").run(userId, role, grantedBy, now());
    },
    revokeRole(userId: string, role: string) {
      if (role === "super_admin") {
        const n = Number((db.prepare("SELECT COUNT(*) AS n FROM admin_roles WHERE role = 'super_admin'").get() as { n: number }).n);
        if (n <= 1) throw new Error("Cannot remove the last super_admin");
      }
      db.prepare("DELETE FROM admin_roles WHERE user_id = ? AND role = ?").run(userId, role);
    },
    allRoles() {
      return db.prepare("SELECT user_id, role, granted_by, granted_at FROM admin_roles ORDER BY granted_at").all() as {
        user_id: string; role: string; granted_by: string | null; granted_at: number;
      }[];
    },
  };
}

/** Synchronous reference implementation (local SQLite). Application code uses `getRepo()` from ./backend, which is asynchronous. */
export type Repo = ReturnType<typeof createRepo>;
