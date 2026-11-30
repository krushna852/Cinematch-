import { eventWeight } from "@/lib/ranking/ranker";
import type { RankEvent } from "@/lib/ranking/types";
import { subjectHash } from "./admin-repo";
import type { Repo } from "./repo";
import { BackendError, type DataPort } from "./ports";

/**
 * InsForge data adapter. STATUS: written against the DOCUMENTED SDK surface (`database.rpc(name, args)` returning `{ data, error }`)
 * and the SQL functions of migration 0005. It has been exercised only against an in-process emulator backed by a real PostgreSQL
 * engine (PGlite) with stubbed auth. It has NEVER been run against InsForge.
 *
 * Every server-side operation is one RPC, so owner mapping (subject -> user_id/guest_id), the MovieLens -> TMDB id translation and
 * atomicity (merge, erase, idempotent insert) live in SQL, not here.
 */
export interface RpcClient {
  database: { rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }> };
}

type Row = Record<string, unknown>;
const num = (v: unknown) => Number(v);

function messageOf(error: unknown): string {
  if (!error) return "";
  if (typeof error === "string") return error;
  const e = error as { message?: unknown; error?: unknown; details?: unknown };
  return String(e.message ?? e.error ?? e.details ?? "");
}

export function createInsforgeRepo(client: RpcClient): DataPort {
  async function call(fn: string, args: Record<string, unknown> = {}): Promise<unknown> {
    let res: { data: unknown; error: unknown };
    try {
      res = await client.database.rpc(fn, args);
    } catch (err) {
      throw new BackendError("backend_unavailable", "The data backend is unavailable.", err instanceof Error ? err.message : String(err));
    }
    if (!res.error) return res.data;
    const m = messageOf(res.error);
    if (m.includes("movie_not_found")) throw new BackendError("movie_not_found", "Movie not found.");
    if (m.includes("invalid_subject")) throw new BackendError("invalid_subject", "Invalid subject.");
    // Same message the local repository throws, so route behaviour is identical.
    if (m.includes("last_super_admin")) throw new Error("Cannot remove the last super_admin");
    throw new BackendError("backend_error", "The data backend rejected the request.", m.slice(0, 300));
  }
  const rows = async (fn: string, args?: Record<string, unknown>) => ((await call(fn, args)) as Row[] | null) ?? [];
  const obj = async (fn: string, args?: Record<string, unknown>) => ((await call(fn, args)) as Row | null) ?? {};
  // Only a real UUID can reference auth.users; anything else (for example the dev-mock marker) is stored as NULL.
  const uuidOrNull = (v: string | undefined) => (v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? v : null);

  return {
    async recordEvent(subject, e) {
      const inserted = await call("cm_record_event", {
        p_subject: subject, p_ml: e.movieId, p_type: e.type, p_value: e.value ?? null, p_surface: e.surface ?? null, p_client: e.clientEventId,
      });
      return { inserted: inserted === true };
    },
    async rankEvents(subject, limit = 200): Promise<RankEvent[]> {
      const r = await rows("cm_rank_events", { p_subject: subject, p_limit: limit });
      return r
        .map((x) => ({ movieId: num(x.movie_id), weight: eventWeight(String(x.event_type), x.value == null ? undefined : num(x.value)), ts: num(x.occurred_at) }))
        .filter((e) => e.weight !== 0)
        .reverse();
    },
    async eventCount(subject) {
      return num(await call("cm_event_count", { p_subject: subject }));
    },
    async hiddenIds(subject) {
      return ((await call("cm_hidden_ids", { p_subject: subject })) as number[]).map(num);
    },
    async watchedIds(subject) {
      return ((await call("cm_watched_ids", { p_subject: subject })) as number[]).map(num);
    },

    async watchlist(subject) {
      return (await rows("cm_watchlist_list", { p_subject: subject })).map((x) => ({ movieId: num(x.movie_id), addedAt: num(x.added_at) }));
    },
    async addWatchlist(subject, movieId, opTs) {
      return (await call("cm_watchlist_add", { p_subject: subject, p_ml: movieId, p_op: opTs ?? null })) === true;
    },
    async removeWatchlist(subject, movieId, opTs) {
      return (await call("cm_watchlist_remove", { p_subject: subject, p_ml: movieId, p_op: opTs ?? null })) === true;
    },
    async inWatchlist(subject, movieId) {
      return (await call("cm_watchlist_has", { p_subject: subject, p_ml: movieId })) === true;
    },

    async setRating(subject, movieId, rating, opTs) {
      return (await call("cm_rating_set", { p_subject: subject, p_ml: movieId, p_rating: rating, p_op: opTs ?? null })) === true;
    },
    async deleteRating(subject, movieId, opTs) {
      return (await call("cm_rating_delete", { p_subject: subject, p_ml: movieId, p_op: opTs ?? null })) === true;
    },
    async getRating(subject, movieId) {
      const v = await call("cm_rating_get", { p_subject: subject, p_ml: movieId });
      return v == null ? null : num(v);
    },
    async ratings(subject) {
      return (await rows("cm_ratings_list", { p_subject: subject })).map((x) => ({ movieId: num(x.movie_id), rating: num(x.rating), updatedAt: num(x.updated_at) }));
    },

    async setFeedback(subject, movieId, state, opTs) {
      return (await call("cm_feedback_set", { p_subject: subject, p_ml: movieId, p_state: state, p_op: opTs ?? null })) === true;
    },
    async clearFeedback(subject, movieId, opTs) {
      return (await call("cm_feedback_clear", { p_subject: subject, p_ml: movieId, p_op: opTs ?? null })) === true;
    },
    async getFeedback(subject, movieId) {
      const v = await call("cm_feedback_get", { p_subject: subject, p_ml: movieId });
      return v === "like" || v === "not_interested" ? v : null;
    },

    async markWatched(subject, movieId, opTs) {
      return (await call("cm_watched_mark", { p_subject: subject, p_ml: movieId, p_op: opTs ?? null })) === true;
    },
    async unmarkWatched(subject, movieId, opTs) {
      return (await call("cm_watched_unmark", { p_subject: subject, p_ml: movieId, p_op: opTs ?? null })) === true;
    },
    async watched(subject) {
      return (await rows("cm_watched_list", { p_subject: subject })).map((x) => ({ movieId: num(x.movie_id), watchedAt: num(x.watched_at) }));
    },

    async clearHistory(subject) {
      await call("cm_history_clear", { p_subject: subject });
    },
    async mergeGuest(guestSubject, userSubject) {
      const r = await obj("cm_merge_guest", { p_guest: guestSubject, p_user: userSubject });
      return { alreadyMerged: r.already_merged === true, eventsMoved: num(r.events_moved), watchlistMoved: num(r.watchlist_moved), ratingsMoved: num(r.ratings_moved) };
    },

    async audit(actor, action, target, detail, requestId) {
      await call("cm_audit", {
        p_actor: actor, p_action: action, p_target_type: target?.type ?? null, p_target_id: target?.id ?? null,
        p_detail: detail === undefined ? null : detail, p_request_id: requestId ?? null,
      });
    },
    async auditLogs(limit = 100) {
      return (await rows("cm_audit_list", { p_limit: limit })).map((x) => ({
        id: num(x.id), actor: String(x.actor), action: String(x.action), target_type: (x.target_type as string | null) ?? null,
        target_id: (x.target_id as string | null) ?? null,
        // local stores JSON text; jsonb::text re-serialises it, so parse-compare in callers, not string-compare
        detail: (x.detail as string | null) ?? null, created_at: num(x.created_at),
      }));
    },

    async hit(key, limit, windowSeconds) {
      const r = await obj("cm_rate_hit", { p_key: key, p_limit: limit, p_window_seconds: windowSeconds });
      return { allowed: r.allowed === true, remaining: num(r.remaining), retryAfter: num(r.retry_after) };
    },
    async stats() {
      const r = await obj("cm_stats");
      return {
        events: num(r.events), eventsLast24h: num(r.events_last_24h), subjects: num(r.subjects),
        watchlistItems: num(r.watchlist_items), ratings: num(r.ratings), auditEntries: num(r.audit_entries),
      };
    },

    async adminRoles(userId) {
      return ((await call("cm_roles_of", { p_user: userId })) as string[]) ?? [];
    },
    async grantRole(userId, role, grantedBy) {
      await call("cm_role_grant", { p_user: userId, p_role: role, p_by: uuidOrNull(grantedBy) });
    },
    async revokeRole(userId, role) {
      await call("cm_role_revoke", { p_user: userId, p_role: role });
    },
    async allRoles() {
      return (await rows("cm_roles_all")).map((x) => ({
        user_id: String(x.user_id), role: String(x.role), granted_by: (x.granted_by as string | null) ?? null, granted_at: num(x.granted_at),
      }));
    },

    async exportSubject(subject) {
      const r = await obj("cm_export_subject", { p_subject: subject });
      const list = (k: string) => (Array.isArray(r[k]) ? (r[k] as Row[]) : []);
      return {
        events: list("events"), watchlist: list("watchlist"), ratings: list("ratings"), feedback: list("feedback"), watched: list("watched"),
      } as ReturnType<Repo["exportSubject"]>;
    },

    async ping() {
      await call("cm_stats");
      return true;
    },

    async sessionCreate(sidHash, userId, ttlSeconds) {
      await call("cm_session_create", { p_sid_hash: sidHash, p_user: userId, p_ttl_seconds: ttlSeconds });
    },
    async sessionGet(sidHash) {
      const r = (await call("cm_session_get", { p_sid_hash: sidHash })) as Row | null;
      if (!r) return null;
      return { userId: String(r.user_id), expiresAt: num(r.expires_at), revokedAt: r.revoked_at == null ? null : num(r.revoked_at) };
    },
    async sessionRevoke(sidHash, all = false) {
      await call("cm_session_revoke", { p_sid_hash: sidHash, p_all: all });
    },

    // ---- admin ----
    async flagOverrides() {
      return Object.fromEntries((await rows("cm_flag_rows")).map((x) => [String(x.key), x.enabled === true]));
    },
    async flagRows() {
      return (await rows("cm_flag_rows")).map((x) => ({
        key: String(x.key), enabled: x.enabled === true ? 1 : 0, updated_by: (x.updated_by as string | null) ?? null, updated_at: num(x.updated_at),
      }));
    },
    async setFlag(key, enabled, actor) {
      await call("cm_flag_set", { p_key: key, p_enabled: enabled, p_actor: actor });
    },
    async getSetting(key) {
      const v = await call("cm_setting_get", { p_key: key });
      return v == null ? null : String(v);
    },
    async setSetting(key, value, actor) {
      await call("cm_setting_set", { p_key: key, p_value: value, p_actor: actor });
    },

    async recordPrivacyRequest(subject, kind, requestedBy) {
      await call("cm_privacy_record", { p_subject_hash: subjectHash(subject), p_kind: kind, p_requested_by: requestedBy });
    },
    async privacyRequests(limit = 100) {
      return (await rows("cm_privacy_list", { p_limit: limit })).map((x) => ({
        id: num(x.id), subject_hash: String(x.subject_hash), kind: String(x.kind), status: String(x.status), created_at: num(x.created_at),
      }));
    },
    async privacyCounts() {
      return (await rows("cm_privacy_counts")).map((x) => ({ kind: String(x.kind), n: num(x.n) }));
    },
    async eraseSubject(subject) {
      const r = await obj("cm_erase_subject", { p_subject: subject });
      return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, num(v)]));
    },

    async purgeExpired(policy, nowSeconds) {
      const r = await obj("cm_purge_expired", {
        p_guest_idle_days: policy.guestIdleDays, p_session_grace_days: policy.sessionGraceDays, p_rate_limit_seconds: policy.rateLimitSeconds,
        ...(nowSeconds === undefined ? {} : { p_now: new Date(nowSeconds * 1000).toISOString() }),
      });
      return { guests: num(r.guests), sessions: num(r.sessions), rate_limits: num(r.rate_limits) };
    },

    async eventsByType(sinceSeconds) {
      return (await rows("cm_events_by_type", { p_since_seconds: sinceSeconds })).map((x) => ({ type: String(x.type), n: num(x.n), subjects: num(x.subjects) }));
    },
    async eventsByDay(days) {
      return (await rows("cm_events_by_day", { p_days: days })).map((x) => ({ day: String(x.day), n: num(x.n) }));
    },
    async eventsBySurface(sinceSeconds, type) {
      return (await rows("cm_events_by_surface", { p_since_seconds: sinceSeconds, p_type: type ?? null })).map((x) => ({ surface: String(x.surface), n: num(x.n) }));
    },
    async userSummary() {
      const r = await obj("cm_user_summary");
      return {
        guests: num(r.guests), mergedGuests: num(r.merged_guests), activeSessions: num(r.active_sessions), revokedSessions: num(r.revoked_sessions),
        staffAccounts: num(r.staff_accounts),
        roleHolders: ((r.role_holders as Row[]) ?? []).map((x) => ({ role: String(x.role), n: num(x.n) })),
      };
    },
    async dbCounts() {
      return Object.fromEntries(Object.entries(await obj("cm_db_counts")).map(([k, v]) => [k, num(v)]));
    },
  };
}
