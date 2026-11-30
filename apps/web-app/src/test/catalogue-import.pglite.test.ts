// @vitest-environment node
/** Catalogue importer: checksum verification, idempotence, crash-resume and the target guard, on a real PostgreSQL engine (PGlite). */
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyCatalogue, assertImportTarget, ImportError, PRODUCTION_CANDIDATE_PROJECT_ID } from "@/lib/store/catalogue-import";
import { createMigratedDb } from "./pglite-backend";

let db: PGlite;
let tmp: string;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

function makeDir(name: string, corrupt = false) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir, { recursive: true });
  const files: Record<string, string> = {
    "chunk-0000-genres.sql": "begin;\ninsert into public.genres (genre_id, name) values (100001, 'Animation') on conflict (genre_id) do update set name = excluded.name;\ncommit;\n",
    "chunk-0001.sql": "begin;\ninsert into public.movies (tmdb_id, movielens_id, imdb_id, title, release_year) values (862, 1, 'tt0114709', 'Toy Story', 1995), (8844, 2, 'tt0113497', 'Jumanji', 1995)\non conflict (tmdb_id) do update set title = excluded.title;\ninsert into public.movie_genres (tmdb_id, genre_id) values (862, 100001) on conflict do nothing;\ncommit;\n",
    "chunk-0002.sql": "begin;\ninsert into public.movies (tmdb_id, movielens_id, title) values (949, 6, 'Heat');\ninsert into public.movies (tmdb_id, movielens_id, title) values (949, 6, 'Heat');\ncommit;\n", // fails: duplicate key
  };
  const chunks = Object.entries(files).map(([file, body]) => {
    fs.writeFileSync(path.join(dir, file), body);
    return { file, rows: 1, sha256: sha(body) };
  });
  if (corrupt) fs.appendFileSync(path.join(dir, "chunk-0001.sql"), "-- tampered\n");
  fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify({ chunks, report: {} }));
  return dir;
}

beforeAll(async () => {
  db = await createMigratedDb();
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cm-import-"));
});
afterAll(async () => {
  await db.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const rb = async () => { await db.exec("rollback"); };

async function count(): Promise<number> {
  return (await db.query<{ n: number }>("select count(*)::int as n from public.movies")).rows[0]!.n;
}

describe("catalogue importer", () => {
  it("refuses a chunk whose checksum differs from the manifest, before writing anything", async () => {
    const dir = makeDir("tampered", true);
    await expect(applyCatalogue({ dir, checkpointPath: path.join(dir, "cp.json"), exec: async (s) => { await db.exec(s); }, recover: rb })).rejects.toMatchObject({ code: "checksum_mismatch" });
    expect(await count()).toBe(0);
  });

  it("stops at a failing chunk, keeps finished chunks, and resumes without redoing them", async () => {
    const dir = makeDir("resume");
    const cp = path.join(dir, "cp.json");
    await expect(applyCatalogue({ dir, checkpointPath: cp, exec: async (s) => { await db.exec(s); }, recover: rb })).rejects.toMatchObject({ code: "chunk_failed" });
    expect(await count()).toBe(2); // chunk 2 rolled back as a transaction
    expect(Object.keys(JSON.parse(fs.readFileSync(cp, "utf8")).done)).toEqual(["chunk-0000-genres.sql", "chunk-0001.sql"]);
    const seen: string[] = [];
    await expect(applyCatalogue({ dir, checkpointPath: cp, exec: async (s, f) => { seen.push(f); await db.exec(s); }, recover: rb })).rejects.toMatchObject({ code: "chunk_failed" });
    expect(seen).toEqual(["chunk-0002.sql"]); // only the unfinished chunk was retried
  });

  it("is idempotent: a second full run changes nothing", async () => {
    const dir = makeDir("again");
    const files = fs.readdirSync(dir).filter((f) => f.startsWith("chunk-000") && !f.endsWith("2.sql"));
    const m = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
    m.chunks = m.chunks.filter((c: { file: string }) => files.includes(c.file));
    fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(m));
    const before = await count();
    await applyCatalogue({ dir, checkpointPath: path.join(dir, "cp.json"), exec: async (s) => { await db.exec(s); }, recover: rb });
    expect(await count()).toBe(before);
    const row = await db.query<{ title: string; release_year: number; movielens_id: number }>("select title, release_year, movielens_id from public.movies where tmdb_id = 862");
    expect(row.rows[0]).toEqual({ title: "Toy Story", release_year: 1995, movielens_id: 1 });
  });

  it("guards the target: production-candidate, missing and unapproved ids are refused", () => {
    expect(() => assertImportTarget(PRODUCTION_CANDIDATE_PROJECT_ID, PRODUCTION_CANDIDATE_PROJECT_ID)).toThrow(ImportError);
    expect(() => assertImportTarget(PRODUCTION_CANDIDATE_PROJECT_ID.toUpperCase(), "x")).toThrow(/production-candidate|approved/);
    expect(() => assertImportTarget(undefined, "abc")).toThrow(ImportError);
    expect(() => assertImportTarget("abc", undefined)).toThrow(ImportError);
    expect(() => assertImportTarget("abc", "def")).toThrow(/does not match/);
    expect(() => assertImportTarget("abc", "abc")).not.toThrow();
  });
});
