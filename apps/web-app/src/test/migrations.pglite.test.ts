// @vitest-environment node
/**
 * LIVE SQL EXECUTION on a real PostgreSQL engine (PGlite = PostgreSQL compiled to WASM, project-local, no service,
 * no Docker, no network). This is NOT InsForge and proves nothing about InsForge-specific behaviour:
 *   - `auth.users`, `auth.uid()` and the `anon`/`authenticated` roles are STUBS written here from the assumptions in
 *     migration 0004 (ADR-005). Whether InsForge provides identical helpers is UNVERIFIED (BLOCKED on authentication).
 *   - Default privileges are granted generously to anon/authenticated so that only RLS policies and the explicit
 *     REVOKEs in the migrations decide access.
 * What it does prove: the SQL parses and applies in order on PostgreSQL, constraints/indexes behave as designed, and
 * the RLS policies isolate users, hide guest rows and keep the audit log append-only under those stubs.
 */
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const DIR = path.resolve(import.meta.dirname, "../../../../backend/database/migrations");
const FILES = fs.readdirSync(DIR).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();

const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";
const GUEST = "33333333-3333-4333-8333-333333333333";
const ev = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

let db: PGlite;

const STUB_AUTH = `
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text unique);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create role anon nologin;
create role authenticated nologin;
grant usage on schema public, auth to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;
`;

async function asUser(uid: string | null, fn: () => Promise<void>) {
  await db.exec(`set role ${uid ? "authenticated" : "anon"}; select set_config('request.jwt.claim.sub', '${uid ?? ""}', false);`);
  try {
    await fn();
  } finally {
    await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);");
  }
}
const count = async (sql: string) => Number(((await db.query<{ n: string }>(`select count(*)::int as n from (${sql}) t`)).rows[0] as { n: number | string }).n);

beforeAll(async () => {
  db = await PGlite.create({ extensions: { pg_trgm } });
  await db.exec(STUB_AUTH);
  for (const f of FILES) await db.exec(fs.readFileSync(path.join(DIR, f), "utf-8"));
  await db.exec(`
    insert into auth.users (id, email) values ('${U1}','u1@example.test'), ('${U2}','u2@example.test');
    insert into public.movies (tmdb_id, title, is_active) values (100,'Active Film',true), (101,'Hidden Film',false);
    insert into public.guest_profiles (guest_id) values ('${GUEST}');
    insert into public.user_events (user_id, tmdb_id, event_type, client_event_id) values ('${U1}',100,'click','${ev(1)}'), ('${U2}',100,'click','${ev(2)}');
    insert into public.user_events (guest_id, tmdb_id, event_type, client_event_id) values ('${GUEST}',100,'click','${ev(3)}');
    insert into public.audit_logs (action) values ('seed');
    insert into public.admin_roles (user_id, role) values ('${U1}','analyst');
  `);
}, 120_000);

afterAll(async () => {
  await db?.close();
});

describe("migrations 0001-0007 on a real PostgreSQL engine (PGlite, stub auth schema)", () => {
  it("all migration files were found and applied in order", () => {
    expect(FILES).toEqual(["0001_core_catalogue.sql", "0002_user_data.sql", "0003_ml_and_ops.sql", "0004_rls.sql", "0005_server_data_plane.sql", "0006_movie_release_year.sql", "0007_retention_purge.sql"]);
  });

  it("every public table has row level security enabled", async () => {
    const r = await db.query<{ relname: string; relrowsecurity: boolean }>(
      "select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' order by 1",
    );
    expect(r.rows.length).toBeGreaterThanOrEqual(25);
    expect(r.rows.filter((x) => !x.relrowsecurity).map((x) => x.relname)).toEqual([]);
  });

  it("check constraints reject bad data", async () => {
    await expect(db.exec("insert into public.movies (tmdb_id, title, poster_path) values (200,'Bad','/../../etc/passwd')")).rejects.toThrow();
    await expect(db.exec("insert into public.movies (tmdb_id, title, vote_average) values (201,'Bad',11)")).rejects.toThrow();
    await expect(db.exec(`insert into public.movie_ratings (user_id, tmdb_id, rating) values ('${U1}',100,6)`)).rejects.toThrow();
    await expect(db.exec(`insert into public.user_events (user_id, tmdb_id, event_type, client_event_id) values ('${U1}',100,'hack','${ev(50)}')`)).rejects.toThrow();
  });

  it("an event must have exactly one owner and reference a real movie", async () => {
    await expect(db.exec(`insert into public.user_events (user_id, guest_id, tmdb_id, event_type, client_event_id) values ('${U1}','${GUEST}',100,'click','${ev(60)}')`)).rejects.toThrow(/one_owner/);
    await expect(db.exec(`insert into public.user_events (tmdb_id, event_type, client_event_id) values (100,'click','${ev(61)}')`)).rejects.toThrow(/one_owner/);
    await expect(db.exec(`insert into public.user_events (user_id, tmdb_id, event_type, client_event_id) values ('${U1}',99999,'click','${ev(62)}')`)).rejects.toThrow(/foreign key/);
  });

  it("event idempotency: same owner + client_event_id is rejected, another owner may reuse the id", async () => {
    await expect(db.exec(`insert into public.user_events (user_id, tmdb_id, event_type, client_event_id) values ('${U1}',100,'click','${ev(1)}')`)).rejects.toThrow(/idempotency|duplicate/);
    await db.exec(`insert into public.user_events (user_id, tmdb_id, event_type, client_event_id) values ('${U2}',100,'click','${ev(1)}')`);
    expect(await count(`select 1 from public.user_events where client_event_id = '${ev(1)}'`)).toBe(2);
    await db.exec("insert into public.user_events (user_id, tmdb_id, event_type, client_event_id) values ('" + U1 + "',100,'click','" + ev(70) + "') on conflict do nothing");
    await db.exec("insert into public.user_events (user_id, tmdb_id, event_type, client_event_id) values ('" + U1 + "',100,'click','" + ev(70) + "') on conflict do nothing");
    expect(await count(`select 1 from public.user_events where client_event_id = '${ev(70)}'`)).toBe(1);
  });

  it("RLS: a user sees only their own events; guest rows and other users are invisible", async () => {
    await asUser(U1, async () => {
      const rows = (await db.query<{ user_id: string | null }>("select user_id from public.user_events")).rows;
      expect(rows.length).toBeGreaterThanOrEqual(2);
      expect(rows.every((r) => r.user_id === U1)).toBe(true);
    });
    await asUser(U2, async () => expect(await count("select 1 from public.user_events where user_id = '" + U1 + "'")).toBe(0));
    await asUser(null, async () => expect(await count("select 1 from public.user_events")).toBe(0)); // anon sees nothing
  });

  it("RLS: clients cannot insert events, read server-only tables, or read inactive movies", async () => {
    await asUser(U1, async () => {
      await expect(db.exec(`insert into public.user_events (user_id, tmdb_id, event_type, client_event_id) values ('${U1}',100,'click','${ev(80)}')`)).rejects.toThrow(/row-level security/);
      for (const t of ["admin_roles", "guest_profiles", "app_sessions", "rate_limits", "audit_logs", "model_versions", "sync_jobs"]) {
        expect(await count(`select 1 from public.${t}`), t).toBe(0);
      }
      expect(await count("select 1 from public.movies where tmdb_id = 101")).toBe(0);
      expect(await count("select 1 from public.movies where tmdb_id = 100")).toBe(1);
    });
    await asUser(null, async () => expect(await count("select 1 from public.movies where tmdb_id = 100")).toBe(1)); // catalogue is public
  });

  it("RLS: a user cannot read or alter another user's rows, nor escalate roles", async () => {
    await db.exec(`insert into public.watchlist_items (user_id, tmdb_id) values ('${U2}', 100)`);
    await asUser(U1, async () => {
      expect(await count("select 1 from public.watchlist_items")).toBe(0);
      await db.exec("delete from public.watchlist_items"); // affects zero rows under RLS
      await expect(db.exec(`insert into public.admin_roles (user_id, role) values ('${U1}','super_admin')`)).rejects.toThrow(/row-level security/);
    });
    expect(await count("select 1 from public.watchlist_items")).toBe(1);
  });

  it("the audit log is append-only for client roles even where RLS would allow it", async () => {
    await asUser(U1, async () => {
      await expect(db.exec("update public.audit_logs set action = 'tampered'")).rejects.toThrow(/permission denied/);
      await expect(db.exec("delete from public.audit_logs")).rejects.toThrow(/permission denied/);
    });
    expect(await count("select 1 from public.audit_logs where action = 'tampered'")).toBe(0);
  });

  it("deleting an auth user cascades to their data (right to erasure) and keeps audit rows", async () => {
    await db.exec(`insert into auth.users (id) values ('44444444-4444-4444-8444-444444444444')`);
    await db.exec(`insert into public.user_events (user_id, tmdb_id, event_type, client_event_id) values ('44444444-4444-4444-8444-444444444444',100,'click','${ev(90)}')`);
    await db.exec(`insert into public.audit_logs (actor_user_id, action) values ('44444444-4444-4444-8444-444444444444','x')`);
    await db.exec("delete from auth.users where id = '44444444-4444-4444-8444-444444444444'");
    expect(await count(`select 1 from public.user_events where client_event_id = '${ev(90)}'`)).toBe(0);
    expect(await count("select 1 from public.audit_logs where action = 'x' and actor_user_id is null")).toBe(1);
  });
});
