#!/usr/bin/env node
/**
 * Apply the MovieLens catalogue import (built by machine-learning/enrichment/catalogue_import.py).
 *
 *   node scripts/import-catalogue.mjs --dir ../../data/processed/catalogue-import --target pglite --pg-dir ../../data/local-pg
 *   node scripts/import-catalogue.mjs --dir ... --target insforge --project-id <id>     (needs INSFORGE_IMPORT_APPROVED_PROJECT_ID=<same id>)
 *
 * `pglite` is a project-local PostgreSQL (WASM): migrations are applied if missing, then the chunks. `insforge` is
 * REFUSED for the production-candidate project and for any id the owner has not approved; it shells out to the
 * InsForge CLI (`db import <file>`) and has NOT been exercised yet (no approved isolated target exists).
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { applyCatalogue, assertImportTarget, ImportError } from "../src/lib/store/catalogue-import.ts";

const arg = (n) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const dir = path.resolve(arg("dir") ?? "../../data/processed/catalogue-import");
const target = arg("target") ?? "pglite";
const checkpointPath = path.join(dir, `checkpoint-${target}.json`);
const migrationsDir = path.resolve(import.meta.dirname, "../../../backend/database/migrations");

async function main() {
  if (target === "pglite") {
    const { PGlite } = await import("@electric-sql/pglite");
    const { pg_trgm } = await import("@electric-sql/pglite/contrib/pg_trgm");
    const pgDir = path.resolve(arg("pg-dir") ?? "../../data/local-pg");
    const db = await PGlite.create(pgDir, { extensions: { pg_trgm } });
    const has = await db.query("select to_regclass('public.movies') as t");
    if (!has.rows[0].t) {
      // local-only stub of the auth schema, exactly as the test harness (this is NOT InsForge)
      await db.exec(`create schema if not exists auth; create table if not exists auth.users (id uuid primary key default gen_random_uuid(), email text unique);
        create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
        do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
        do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;`);
      for (const f of fs.readdirSync(migrationsDir).filter((x) => /^\d{4}_.*\.sql$/.test(x)).sort()) await db.exec(fs.readFileSync(path.join(migrationsDir, f), "utf8"));
    }
    const r = await applyCatalogue({ dir, checkpointPath, exec: async (sql) => { await db.exec(sql); }, recover: async () => { await db.exec("rollback"); }, onProgress: (f, i, n) => console.log(`[${i}/${n}] ${f}`) });
    const c = await db.query("select count(*)::int as n from public.movies");
    console.log(JSON.stringify({ ...r, moviesInDb: c.rows[0].n }));
    await db.close();
  } else if (target === "insforge") {
    assertImportTarget(arg("project-id"), process.env.INSFORGE_IMPORT_APPROVED_PROJECT_ID);
    const r = await applyCatalogue({
      dir, checkpointPath, onProgress: (f, i, n) => console.log(`[${i}/${n}] ${f}`),
      exec: async (_sql, file) => {
        const p = spawnSync("npx", ["@insforge/cli", "db", "import", path.join(dir, file)], { stdio: "inherit", shell: true });
        if (p.status !== 0) throw new Error(`insforge db import exited ${p.status}`);
      },
    });
    console.log(JSON.stringify(r));
  } else {
    throw new Error(`unknown target ${target}`);
  }
}

main().catch((e) => {
  console.error(e instanceof ImportError ? `${e.code}: ${e.message}` : e);
  process.exit(1);
});
