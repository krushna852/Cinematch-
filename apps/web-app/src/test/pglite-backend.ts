/**
 * Test harness: a real PostgreSQL engine (PGlite = PostgreSQL compiled to WASM; project-local, no service, no network) with
 * the repository migrations applied, plus an emulator of the DOCUMENTED InsForge `database.rpc(name, args)` call.
 *
 * What this is NOT: InsForge. `auth.users`, `auth.uid()` and the `anon`/`authenticated` roles are STUBS written from the
 * assumptions in migration 0004. The emulator only forwards an RPC to the matching SQL function with named arguments (the way
 * PostgREST does); it knows nothing of InsForge routing, API keys or role mapping. Results prove the SQL and the adapter,
 * never "InsForge works".
 */
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import type { RpcClient } from "@/lib/store/insforge-repo";

export const MIGRATIONS_DIR = path.resolve(import.meta.dirname, "../../../../backend/database/migrations");
export const MIGRATION_FILES = fs.readdirSync(MIGRATIONS_DIR).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();

export const STUB_AUTH = `
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text unique);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create role anon nologin;
create role authenticated nologin;
grant usage on schema public, auth to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;
`;

export async function createMigratedDb(): Promise<PGlite> {
  const db = await PGlite.create({ extensions: { pg_trgm } });
  await db.exec(STUB_AUTH);
  for (const f of MIGRATION_FILES) await db.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, f), "utf-8"));
  return db;
}

/** Forwards `rpc(fn, args)` to `public.fn(p_x => $1, ...)`, returning `{ data, error }` like the SDK. */
export function emulatedRpcClient(db: PGlite, calls?: string[]): RpcClient {
  return {
    database: {
      async rpc(fn, args = {}) {
        if (!/^cm_[a-z_]+$/.test(fn)) return { data: null, error: { message: `unknown function ${fn}` } };
        calls?.push(fn);
        const keys = Object.keys(args);
        const sql = `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as r`;
        const params = keys.map((k) => {
          const v = args[k];
          return v !== null && typeof v === "object" ? JSON.stringify(v) : v;
        });
        try {
          const res = await db.query<{ r: unknown }>(sql, params);
          return { data: res.rows[0]?.r ?? null, error: null };
        } catch (e) {
          return { data: null, error: { message: e instanceof Error ? e.message : String(e) } };
        }
      },
    },
  };
}

/** Fixed identities and catalogue used by the contract tests. MovieLens ids 1..12 map to tmdb ids 1000+id. */
export const USERS = {
  a: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  b: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  c: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
} as const;
export const GUESTS = {
  a: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
  b: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
} as const;
export const MOVIE_IDS = Array.from({ length: 12 }, (_, i) => i + 1);

const MUTABLE = [
  "user_events", "watchlist_items", "movie_ratings", "movie_feedback", "watched_movies", "identity_merges", "guest_profiles",
  "app_sessions", "rate_limits", "audit_logs", "admin_roles", "feature_flags", "app_settings", "privacy_requests",
];

/** Empties every mutable table and re-seeds users and movies so each test starts from the same state. */
export async function resetMigratedDb(db: PGlite) {
  await db.exec(`truncate ${MUTABLE.map((t) => `public.${t}`).join(", ")} restart identity cascade; truncate public.movies cascade; delete from auth.users;`);
  await db.exec(`insert into auth.users (id, email) values ${Object.values(USERS).map((u, i) => `('${u}','u${i}@example.test')`).join(",")};`);
  await db.exec(
    `insert into public.movies (tmdb_id, movielens_id, title) values ${MOVIE_IDS.map((m) => `(${1000 + m}, ${m}, 'Film ${m}')`).join(",")};`,
  );
}
