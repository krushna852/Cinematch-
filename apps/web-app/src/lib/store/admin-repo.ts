import "server-only";
import { sha256Hex } from "@/lib/security/crypto";
import { getDb, now, type Db } from "./local-store";

export const OWNED_TABLES = ["user_events", "watchlist_items", "movie_ratings", "movie_feedback", "watched_movies"] as const;

/** Privacy requests store only a one-way hash of the subject, never the raw identifier. */
export const subjectHash = (subject: string) => sha256Hex(`privacy|${subject}`).slice(0, 16);

export function createAdminRepo(db: Db = getDb()) {
  const one = (sql: string, ...args: (string | number)[]) => Number((db.prepare(sql).get(...args) as { n: number }).n);
  return {
    // ---- feature flags and settings ----
    flagOverrides(): Record<string, boolean> {
      return Object.fromEntries((db.prepare("SELECT key, enabled FROM feature_flags").all() as { key: string; enabled: number }[]).map((r) => [r.key, r.enabled === 1]));
    },
    flagRows() {
      return db.prepare("SELECT key, enabled, updated_by, updated_at FROM feature_flags").all() as { key: string; enabled: number; updated_by: string | null; updated_at: number }[];
    },
    setFlag(key: string, enabled: boolean, actor: string) {
      db.prepare(
        "INSERT INTO feature_flags (key, enabled, updated_by, updated_at) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = excluded.updated_at",
      ).run(key, enabled ? 1 : 0, actor, now());
    },
    getSetting(key: string): string | null {
      return (db.prepare("SELECT value FROM app_settings WHERE key = ?").get(key) as { value: string } | undefined)?.value ?? null;
    },
    setSetting(key: string, value: string | null, actor: string) {
      if (value === null || value === "") db.prepare("DELETE FROM app_settings WHERE key = ?").run(key);
      else
        db.prepare(
          "INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at",
        ).run(key, value, actor, now());
    },

    // ---- privacy ----
    recordPrivacyRequest(subject: string, kind: "export" | "clear_history" | "admin_erasure", requestedBy: string) {
      db.prepare("INSERT INTO privacy_requests (subject_hash, kind, status, requested_by, created_at) VALUES (?,?, 'completed', ?, ?)").run(subjectHash(subject), kind, requestedBy, now());
    },
    privacyRequests(limit = 100) {
      return db.prepare("SELECT id, subject_hash, kind, status, created_at FROM privacy_requests ORDER BY id DESC LIMIT ?").all(limit) as {
        id: number; subject_hash: string; kind: string; status: string; created_at: number;
      }[];
    },
    privacyCounts() {
      return db.prepare("SELECT kind, COUNT(*) AS n FROM privacy_requests GROUP BY kind").all() as { kind: string; n: number }[];
    },
    /** Admin erasure of one subject's behavioural data. Returns rows deleted per table. Roles and sessions are not touched. */
    eraseSubject(subject: string) {
      const deleted: Record<string, number> = {};
      db.exec("BEGIN IMMEDIATE");
      try {
        for (const t of OWNED_TABLES) deleted[t] = Number(db.prepare(`DELETE FROM ${t} WHERE subject = ?`).run(subject).changes);
        db.prepare("DELETE FROM item_ops WHERE subject = ?").run(subject);
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
      return deleted;
    },

    /**
     * Retention purge. Deletes only data past the windows named by the caller: guest profiles idle too long (with all their rows),
     * sessions expired/revoked past a grace period, and old rate-limit windows. Signed-in users' data, roles and audit logs are
     * never touched. `nowSeconds` lets tests age data without sleeping. Windows below the floors are refused.
     */
    purgeExpired(policy: { guestIdleDays: number; sessionGraceDays: number; rateLimitSeconds: number }, nowSeconds: number = now()) {
      if (policy.guestIdleDays < 30 || policy.sessionGraceDays < 1 || policy.rateLimitSeconds < 60) throw new Error("retention_window_too_short");
      db.exec("BEGIN IMMEDIATE");
      try {
        const idleCut = nowSeconds - policy.guestIdleDays * 86400;
        const guests = (db.prepare("SELECT guest_id FROM guest_profiles WHERE last_seen < ?").all(idleCut) as { guest_id: string }[]).map((r) => r.guest_id);
        for (const gid of guests) {
          for (const t of OWNED_TABLES) db.prepare(`DELETE FROM ${t} WHERE subject = ?`).run(gid);
          db.prepare("DELETE FROM item_ops WHERE subject = ?").run(gid);
          db.prepare("DELETE FROM identity_merges WHERE guest_id = ?").run(gid);
          db.prepare("DELETE FROM guest_profiles WHERE guest_id = ?").run(gid);
        }
        const sessCut = nowSeconds - policy.sessionGraceDays * 86400;
        const sessions = Number(db.prepare("DELETE FROM app_sessions WHERE expires_at < ? OR revoked_at < ?").run(sessCut, sessCut).changes);
        const rateLimits = Number(db.prepare("DELETE FROM rate_limits WHERE window_start < ?").run(nowSeconds - policy.rateLimitSeconds).changes);
        db.exec("COMMIT");
        return { guests: guests.length, sessions, rate_limits: rateLimits };
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },

    // ---- analytics (aggregates only; no per-person data) ----
    eventsByType(sinceSeconds: number) {
      return db.prepare("SELECT event_type AS type, COUNT(*) AS n, COUNT(DISTINCT subject) AS subjects FROM user_events WHERE occurred_at >= ? GROUP BY event_type ORDER BY n DESC").all(now() - sinceSeconds) as {
        type: string; n: number; subjects: number;
      }[];
    },
    eventsByDay(days: number) {
      return db.prepare("SELECT date(occurred_at, 'unixepoch') AS day, COUNT(*) AS n FROM user_events WHERE occurred_at >= ? GROUP BY day ORDER BY day").all(now() - days * 86400) as { day: string; n: number }[];
    },
    eventsBySurface(sinceSeconds: number, type?: string) {
      return db.prepare(`SELECT COALESCE(surface,'(none)') AS surface, COUNT(*) AS n FROM user_events WHERE occurred_at >= ? ${type ? "AND event_type = ?" : ""} GROUP BY surface ORDER BY n DESC LIMIT 20`).all(
        ...(type ? [now() - sinceSeconds, type] : [now() - sinceSeconds]),
      ) as { surface: string; n: number }[];
    },
    userSummary() {
      return {
        guests: one("SELECT COUNT(*) AS n FROM guest_profiles"),
        mergedGuests: one("SELECT COUNT(*) AS n FROM identity_merges"),
        activeSessions: one("SELECT COUNT(*) AS n FROM app_sessions WHERE revoked_at IS NULL AND expires_at > ?", now()),
        revokedSessions: one("SELECT COUNT(*) AS n FROM app_sessions WHERE revoked_at IS NOT NULL"),
        staffAccounts: one("SELECT COUNT(DISTINCT user_id) AS n FROM admin_roles"),
        roleHolders: db.prepare("SELECT role, COUNT(*) AS n FROM admin_roles GROUP BY role ORDER BY role").all() as { role: string; n: number }[],
      };
    },
    dbCounts() {
      return Object.fromEntries(["user_events", "watchlist_items", "movie_ratings", "audit_logs", "rate_limits"].map((t) => [t, one(`SELECT COUNT(*) AS n FROM ${t}`)]));
    },
  };
}

/** Synchronous reference implementation (local SQLite). Application code uses `getAdminRepo()` from ./backend. */
export type AdminRepo = ReturnType<typeof createAdminRepo>;
