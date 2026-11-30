import "server-only";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { getEnv } from "@/lib/env";

/**
 * LOCAL DEVELOPMENT STORE (SQLite). This is NOT the InsForge integration. It implements the same
 * logical tables as backend/database so API behaviour can be tested without cloud credentials.
 * Subjects are strings: "g:<guestUuid>" for guests, "u:<userId>" for signed-in users.
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS user_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  subject TEXT NOT NULL, movie_id INTEGER NOT NULL, event_type TEXT NOT NULL, value REAL,
  surface TEXT, client_event_id TEXT NOT NULL, occurred_at INTEGER NOT NULL,
  UNIQUE (subject, client_event_id)
);
CREATE INDEX IF NOT EXISTS idx_events_subject ON user_events (subject, occurred_at DESC);
CREATE TABLE IF NOT EXISTS watchlist_items (subject TEXT NOT NULL, movie_id INTEGER NOT NULL, added_at INTEGER NOT NULL, PRIMARY KEY (subject, movie_id));
CREATE TABLE IF NOT EXISTS movie_ratings (subject TEXT NOT NULL, movie_id INTEGER NOT NULL, rating REAL NOT NULL CHECK (rating BETWEEN 0.5 AND 5), updated_at INTEGER NOT NULL, PRIMARY KEY (subject, movie_id));
CREATE TABLE IF NOT EXISTS movie_feedback (subject TEXT NOT NULL, movie_id INTEGER NOT NULL, state TEXT NOT NULL CHECK (state IN ('like','not_interested')), updated_at INTEGER NOT NULL, PRIMARY KEY (subject, movie_id));
-- Latest client-supplied operation time per (subject, kind, movie) for feedback, watchlist, watched and rating writes: makes them order-independent (a late, older request is ignored).
CREATE TABLE IF NOT EXISTS item_ops (subject TEXT NOT NULL, kind TEXT NOT NULL, movie_id INTEGER NOT NULL, op_ts INTEGER NOT NULL, PRIMARY KEY (subject, kind, movie_id));
CREATE TABLE IF NOT EXISTS watched_movies (subject TEXT NOT NULL, movie_id INTEGER NOT NULL, watched_at INTEGER NOT NULL, PRIMARY KEY (subject, movie_id));
CREATE TABLE IF NOT EXISTS guest_profiles (guest_id TEXT PRIMARY KEY, first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL, merged_into TEXT);
CREATE TABLE IF NOT EXISTS identity_merges (guest_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, events_moved INTEGER, watchlist_moved INTEGER, ratings_moved INTEGER, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS rate_limits (key TEXT NOT NULL, window_start INTEGER NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (key, window_start));
CREATE TABLE IF NOT EXISTS audit_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, actor TEXT NOT NULL, action TEXT NOT NULL, target_type TEXT, target_id TEXT, detail TEXT, request_id TEXT, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS admin_roles (user_id TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('super_admin','content_admin','ml_admin','analyst','moderator')), granted_by TEXT, granted_at INTEGER NOT NULL, PRIMARY KEY (user_id, role));
CREATE TABLE IF NOT EXISTS feature_flags (key TEXT PRIMARY KEY, enabled INTEGER NOT NULL CHECK (enabled IN (0,1)), updated_by TEXT, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_by TEXT, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS privacy_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT, subject_hash TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('export','clear_history','admin_erasure')),
  status TEXT NOT NULL CHECK (status IN ('completed')), requested_by TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS app_sessions (sid_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, revoked_at INTEGER);
`;

export type Db = DatabaseSync;
const g = globalThis as unknown as { __cmDb?: Db };

export function openDb(file: string): Db {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  db.exec(SCHEMA);
  return db;
}

export function getDb(): Db {
  if (!g.__cmDb) g.__cmDb = openDb(path.resolve(/*turbopackIgnore: true*/ process.cwd(), getEnv().DEV_STORE_PATH));
  return g.__cmDb;
}

export const now = () => Math.floor(Date.now() / 1000);
