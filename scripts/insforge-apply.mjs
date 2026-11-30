#!/usr/bin/env node
/**
 * Applies the database to the InsForge project linked in the current directory (run `npx -y @insforge/cli link` first).
 *
 *   node scripts/insforge-apply.mjs migrations                       apply backend/database/migrations/*.sql in order
 *   node scripts/insforge-apply.mjs seed --dir data/processed/catalogue-import    load the MovieLens catalogue chunks
 *
 * - The InsForge CLI wants timestamped file names, so the numbered migrations (0001_...) are copied under timestamped
 *   names into a temporary folder; the repository files are never renamed or edited. Already-applied versions are skipped.
 * - `seed` verifies each chunk's SHA-256 against manifest.json, sends idempotent upserts in small batches through
 *   `db query`, and records progress in <dir>/seed-checkpoint.json so an interrupted run resumes.
 * - It refuses to run unless the linked project matches --project-id (or INSFORGE_EXPECT_PROJECT_ID), so you never write to
 *   the wrong project by accident.
 * Nothing here prints keys. The link file (.insforge/project.json) is copied into the temporary folder and removed afterwards.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const [cmd] = process.argv.slice(2);
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const repo = path.resolve(import.meta.dirname, "..");
const linkFile = path.join(process.cwd(), ".insforge", "project.json");
if (!fs.existsSync(linkFile)) { console.error("No .insforge/project.json here. Run `npx -y @insforge/cli link` in this directory first."); process.exit(2); }
const link = JSON.parse(fs.readFileSync(linkFile, "utf8"));
const expected = arg("project-id", process.env.INSFORGE_EXPECT_PROJECT_ID);
if (!expected) { console.error(`Linked project is "${link.project_name}" (${link.project_id}). Re-run with --project-id ${link.project_id} to confirm this is the project to change.`); process.exit(2); }
if (expected !== link.project_id) { console.error(`Refusing: linked project ${link.project_id} does not match --project-id ${expected}.`); process.exit(2); }

const npx = process.platform === "win32" ? "npx.cmd" : "npx";
function cliEntry() {
  spawnSync(npx, ["-y", "@insforge/cli", "--version"], { encoding: "utf8", shell: process.platform === "win32" }); // populate the npx cache
  const cache = spawnSync("npm", ["config", "get", "cache"], { encoding: "utf8", shell: process.platform === "win32" }).stdout.trim();
  const base = path.join(cache, "_npx");
  for (const d of fs.existsSync(base) ? fs.readdirSync(base) : []) {
    const p = path.join(base, d, "node_modules", "@insforge", "cli", "dist", "index.js");
    if (fs.existsSync(p)) return p;
  }
  throw new Error("Could not locate the InsForge CLI in the npx cache.");
}
const cli = cliEntry();
const stage = fs.mkdtempSync(path.join(os.tmpdir(), "insforge-apply-"));
fs.mkdirSync(path.join(stage, ".insforge"));
fs.copyFileSync(linkFile, path.join(stage, ".insforge", "project.json"));
const cleanup = () => fs.rmSync(stage, { recursive: true, force: true });
process.on("exit", cleanup);
const insforge = (args, inherit = false) => spawnSync(process.execPath, [cli, ...args], { cwd: stage, encoding: "utf8", stdio: inherit ? "inherit" : "pipe" });

if (cmd === "migrations") {
  const dir = path.join(repo, "backend", "database", "migrations");
  const files = fs.readdirSync(dir).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();
  fs.mkdirSync(path.join(stage, "migrations"));
  files.forEach((f, i) => {
    const name = f.replace(/^\d{4}_/, "").replace(/\.sql$/, "").toLowerCase().replace(/[^a-z0-9]+/g, "-");
    fs.copyFileSync(path.join(dir, f), path.join(stage, "migrations", `${20261126100001 + i}_${name}.sql`));
  });
  console.log(`Applying ${files.length} migration file(s) to ${link.project_name} (${link.project_id}) ...`);
  const r = insforge(["db", "migrations", "up", "--all"], true);
  process.exit(r.status ?? 1);
} else if (cmd === "seed") {
  const dir = path.resolve(arg("dir", path.join(repo, "data", "processed", "catalogue-import")));
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
  const ckPath = path.join(dir, "seed-checkpoint.json");
  const done = fs.existsSync(ckPath) ? JSON.parse(fs.readFileSync(ckPath, "utf8")) : {};
  const run = (sql) => {
    const flat = sql.replace(/\s*\n\s*/g, " ").trim();
    if (flat.length > 28000) throw new Error("batch too large for the command line");
    const r = insforge(["db", "query", flat]);
    if (r.status !== 0) throw new Error(`db query failed (${r.status}): ${(r.stderr || r.stdout).slice(0, 300)}`);
  };
  const batches = (sql, maxRows) => {
    const lines = sql.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("--") && !/^(begin|commit);$/i.test(l.trim()));
    const out = [];
    for (let i = 0; i < lines.length;) {
      if (/^insert into .* values\s*$/i.test(lines[i])) {
        let j = i + 1; const rows = [];
        while (j < lines.length && !/^on conflict/i.test(lines[j])) rows.push(lines[j++]);
        for (let k = 0; k < rows.length; k += maxRows) out.push(`${lines[i]}\n${rows.slice(k, k + maxRows).map((r) => r.replace(/,\s*$/, "")).join(",\n")}\n${lines[j]}`);
        i = j + 1;
      } else out.push(lines[i++]);
    }
    return out;
  };
  let applied = 0, rows = 0;
  for (const c of manifest.chunks) {
    const text = fs.readFileSync(path.join(dir, c.file), "utf8");
    const sha = createHash("sha256").update(text, "utf8").digest("hex");
    if (sha !== c.sha256) throw new Error(`checksum mismatch for ${c.file}`);
    if (done[c.file] === sha) continue;
    for (const b of batches(text, 120)) run(b);
    done[c.file] = sha; fs.writeFileSync(ckPath, JSON.stringify(done, null, 1));
    applied++; rows += c.rows; console.log(`[${applied}] ${c.file}`);
  }
  console.log(JSON.stringify({ chunksApplied: applied, rows }));
} else {
  console.error("Usage: node scripts/insforge-apply.mjs <migrations|seed> --project-id <id> [--dir <catalogue-import dir>]");
  process.exit(2);
}
