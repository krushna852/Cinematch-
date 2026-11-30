// @vitest-environment node
/**
 * The InsForge data adapter exercised against migration 0005's SQL functions on a real PostgreSQL engine (PGlite/WASM) through an
 * emulator of the DOCUMENTED `database.rpc` call. STUB auth schema. This is NOT a test of InsForge: routing, API-key role mapping,
 * the real auth schema and RLS-bypass behaviour of the server key are all UNVERIFIED (BLOCKED on an authorised isolated project).
 */
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createInsforgeRepo } from "@/lib/store/insforge-repo";
import { BackendError, type DataPort } from "@/lib/store/ports";
import { createMigratedDb, emulatedRpcClient, GUESTS, resetMigratedDb, USERS } from "./pglite-backend";
import { defineRepoContract } from "./repo-contract";

let db: PGlite;
let port: DataPort;
const calls: string[] = [];

beforeAll(async () => {
  db = await createMigratedDb();
  port = createInsforgeRepo(emulatedRpcClient(db, calls));
}, 180_000);
afterAll(async () => {
  await db?.close();
});

defineRepoContract("InsForge adapter over SQL functions (PGlite emulator, stub auth; NOT InsForge)", async () => ({
  get port() {
    return port;
  },
  reset: () => resetMigratedDb(db),
  async close() {},
}));

const ev = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const U1 = `u:${USERS.a}`;
const G1 = `g:${GUESTS.a}`;
const count = async (sql: string) => Number(((await db.query<{ n: number | string }>(`select count(*)::int as n from (${sql}) t`)).rows[0] as { n: number | string }).n);

describe("adapter and migration 0005 specifics", () => {
  beforeEach(() => resetMigratedDb(db));

  it("an unknown movie is a structured movie_not_found error, never a silent write", async () => {
    for (const run of [
      () => port.recordEvent(U1, { movieId: 999, type: "click", clientEventId: ev(1) }),
      () => port.addWatchlist(U1, 999),
      () => port.setRating(U1, 999, 3),
      () => port.setFeedback(U1, 999, "like"),
      () => port.markWatched(U1, 999),
    ]) {
      await expect(run()).rejects.toMatchObject({ name: "BackendError", code: "movie_not_found" });
    }
    expect(await count("select 1 from public.user_events")).toBe(0);
  });

  it("malformed subjects are rejected before any row is touched", async () => {
    for (const bad of ["x:1", "u:not-a-uuid", "", `u:${USERS.a}; drop table public.movies`]) {
      await expect(port.addWatchlist(bad, 1)).rejects.toMatchObject({ code: "invalid_subject" });
    }
    expect(await count("select 1 from public.movies")).toBe(12);
  });

  it("a signed-in subject that does not exist in auth.users is refused by the foreign key", async () => {
    await expect(port.addWatchlist("u:99999999-9999-4999-8999-999999999999", 1)).rejects.toBeInstanceOf(BackendError);
    expect(await count("select 1 from public.watchlist_items")).toBe(0);
  });

  it("guest merge is atomic: when the user is unknown nothing moves and no merge is recorded", async () => {
    await port.recordEvent(G1, { movieId: 1, type: "click", clientEventId: ev(1) });
    await port.addWatchlist(G1, 2);
    await expect(port.mergeGuest(G1, "u:99999999-9999-4999-8999-999999999999")).rejects.toBeInstanceOf(BackendError);
    expect(await port.eventCount(G1)).toBe(1);
    expect(await port.watchlist(G1)).toHaveLength(1);
    expect(await count("select 1 from public.identity_merges")).toBe(0);
  });

  it("merge refuses to be called with the subjects the wrong way round", async () => {
    await expect(port.mergeGuest(U1, G1)).rejects.toMatchObject({ code: "invalid_subject" });
  });

  it("concurrent duplicate events leave exactly one row and exactly one 'inserted'", async () => {
    const results = await Promise.all(Array.from({ length: 12 }, () => port.recordEvent(G1, { movieId: 3, type: "click", clientEventId: ev(7) })));
    expect(results.filter((r) => r.inserted)).toHaveLength(1);
    expect(await port.eventCount(G1)).toBe(1);
  });

  it("every server function runs as its owner with a pinned search_path and is closed to client roles", async () => {
    const fns = (await db.query<{ proname: string; prosecdef: boolean; proconfig: string[] | null }>(
      "select p.proname, p.prosecdef, p.proconfig from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'cm\\_%'",
    )).rows;
    expect(fns.length).toBeGreaterThanOrEqual(45);
    for (const f of fns) {
      expect(f.prosecdef, f.proname).toBe(true);
      expect(f.proconfig?.some((c) => c.startsWith("search_path=")), f.proname).toBe(true);
    }
    for (const role of ["anon", "authenticated"]) {
      await db.exec(`set role ${role}`);
      try {
        await expect(db.query("select public.cm_stats()")).rejects.toThrow(/permission denied/);
        await expect(db.query("select public.cm_record_event('u:" + USERS.a + "', 1, 'click', null, null, '" + ev(1) + "')")).rejects.toThrow(/permission denied/);
      } finally {
        await db.exec("reset role");
      }
    }
  });

  it("the admin tables added by 0005 are invisible and unwritable to client roles", async () => {
    await port.setFlag("feed_mmr", false, U1);
    await port.setSetting("announcement", "hi", U1);
    await port.recordPrivacyRequest(U1, "export", U1);
    for (const role of ["anon", "authenticated"]) {
      await db.exec(`set role ${role}`);
      try {
        for (const t of ["feature_flags", "app_settings", "privacy_requests"]) {
          expect(await count(`select 1 from public.${t}`), `${role} ${t}`).toBe(0);
        }
        await expect(db.exec("insert into public.feature_flags (key, enabled) values ('feed_mmr', true)")).rejects.toThrow(/row-level security|permission denied/);
      } finally {
        await db.exec("reset role");
      }
    }
  });

  it("session ids never reach the database: only a SHA-256 hex is accepted and stored as bytes", async () => {
    await expect(port.sessionCreate("plain-session-id", USERS.a, 60)).rejects.toBeInstanceOf(BackendError);
    await port.sessionCreate("ab".repeat(32), USERS.a, 60);
    expect(await count("select 1 from public.app_sessions where sid_hash = decode('" + "ab".repeat(32) + "','hex')")).toBe(1);
    expect(await port.sessionGet("not-hex")).toBeNull();
  });

  it("audit log rows written through the adapter cannot be changed by client roles", async () => {
    await port.audit(U1, "adapter.test", undefined, { ok: true }, ev(5));
    await db.exec("set role authenticated");
    try {
      await expect(db.exec("update public.audit_logs set action = 'x'")).rejects.toThrow(/permission denied/);
      await expect(db.exec("delete from public.audit_logs")).rejects.toThrow(/permission denied/);
    } finally {
      await db.exec("reset role");
    }
    expect((await port.auditLogs(5))[0].action).toBe("adapter.test");
  });

  it("deleting an auth user cascades through every new session and merge row (right to erasure)", async () => {
    await port.sessionCreate("cd".repeat(32), USERS.c, 60);
    await port.recordEvent(`u:${USERS.c}`, { movieId: 1, type: "click", clientEventId: ev(9) });
    await db.exec(`delete from auth.users where id = '${USERS.c}'`);
    expect(await count(`select 1 from public.app_sessions where user_id = '${USERS.c}'`)).toBe(0);
    expect(await count(`select 1 from public.user_events where user_id = '${USERS.c}'`)).toBe(0);
  });
});

describe("adapter failure handling", () => {
  it("a transport failure becomes backend_unavailable with a fixed message that carries no provider text", async () => {
    const down = createInsforgeRepo({
      database: {
        rpc: async () => {
          throw new Error("connect ECONNREFUSED 10.1.2.3:443 secret-host.internal");
        },
      },
    });
    const err = (await down.eventCount(U1).catch((e) => e)) as BackendError;
    expect(err).toBeInstanceOf(BackendError);
    expect(err.code).toBe("backend_unavailable");
    expect(err.message).toBe("The data backend is unavailable.");
    expect(err.message).not.toMatch(/ECONNREFUSED|secret-host|10\.1/);
  });

  it("an error object from the SDK is mapped without leaking its text to the message", async () => {
    const bad = createInsforgeRepo({ database: { rpc: async () => ({ data: null, error: { message: 'relation "secret_table" does not exist' } }) } });
    const err = (await bad.eventCount(U1).catch((e) => e)) as BackendError;
    expect(err.code).toBe("backend_error");
    expect(err.message).not.toContain("secret_table");
  });
});
