#!/usr/bin/env node
/**
 * Builds the two distributable archives from the COMMITTED state of this repository (git ls-files), using an explicit
 * allowlist/denylist, a clean staging directory outside the repository, and a secret/forbidden-path scan.
 *
 *   node scripts/package-release.mjs --out D:\CineMatch-Release [--only source|deploy]
 *
 *  - CineMatch_AI_Source_Code.zip      complete portable source (no node_modules/.next/.git/.env, no MovieLens-derived data).
 *  - CineMatch_AI_Hostinger_Deploy.zip flat Next.js project for a managed Node.js host that builds it (npm ci && next build).
 *
 * MovieLens-derived runtime files are never placed in either archive (GroupLens terms); see docs/DATA_SETUP.md.
 * Requires: git, tar (bsdtar, ships with Windows 10+/macOS), Node 24.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const outDir = path.resolve(arg("out", path.join(root, "release-archives")));
const only = arg("only");
const run = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 1 << 28, ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.slice(0, 3).join(" ")} failed (${r.status}): ${(r.stderr || r.stdout || "").slice(0, 400)}`);
  return r.stdout;
};

// ---- guards / file list ----
// In a git checkout the archives are built from tracked files of a clean tree. In an extracted source archive (no .git)
// every file that is not build output, a dependency folder, a local secret or generated data is used instead.
const inGit = fs.existsSync(path.join(root, ".git"));
let commit = "unknown (built from an extracted source archive)";
let tracked;
if (inGit) {
  if (run("git", ["status", "--porcelain", "--untracked-files=no"], { cwd: root }).trim()) throw new Error("Working tree has uncommitted changes to tracked files; commit first so the archive matches a commit.");
  commit = run("git", ["rev-parse", "HEAD"], { cwd: root }).trim();
  tracked = run("git", ["ls-files", "-z"], { cwd: root }).split("\0").filter(Boolean);
} else {
  const SKIP = /(^|\/)(node_modules|\.next|\.git|\.tools|\.insforge|\.data|test-results|playwright-report|__pycache__|\.venv|release-archives)(\/|$)|^data\/(raw|processed|local-pg|tmdb-cache)(\/|$)|(^|\/)\.env(\..*)?$|\.(log|sqlite|zip)$/i;
  const walk = (d, b = d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name), b) : [path.relative(b, path.join(d, e.name)).replaceAll("\\", "/")]));
  tracked = walk(root).filter((f) => !SKIP.test(f) || /(^|\/)\.env(\.production)?\.example$/.test(f));
}

// ---- policy ----
// Owner-side policy (agent/tool paths and branding patterns) lives in scripts/release-policy.json, which is itself left out of the
// source archive; an extracted copy has none of those paths, so the checks that depend on it are simply skipped there.
const policyFile = path.join(root, "scripts", "release-policy.json");
const policy = fs.existsSync(policyFile) ? JSON.parse(fs.readFileSync(policyFile, "utf8")) : { denySource: [], brand: null };
const DENY_SOURCE = [
  ...policy.denySource.map((r) => new RegExp(r)),
  /^deployment\/hostinger\/(README|Runbooks)\.md$/, /^README\.md$/, /^\.env\.example$/, /^\.gitignore$/,
];
const FORBIDDEN_PATH = /(^|\/)(\.env(\..*)?|\.insforge|\.git|node_modules|\.next|\.tools|\.data|test-results|playwright-report|__pycache__|\.venv)(\/|$)|\.(log|sqlite|db|zip|pem|key|pfx)$/i;
const FORBIDDEN_ALLOW = /(^|\/)(\.env\.example|\.env\.production\.example)$|(^|\/)env(\.production)?\.example$/;
const BRAND = policy.brand ? new RegExp(policy.brand, "i") : null;
const SECRET_PATTERNS = [
  [/AIza[0-9A-Za-z_\-]{30,}/, "google api key"], [/\bsk-[A-Za-z0-9]{20,}/, "sk- key"], [/\bik_[a-f0-9]{20,}/, "insforge api key"],
  [/eyJ[A-Za-z0-9_\-]{15,}\.[A-Za-z0-9_\-]{15,}\.[A-Za-z0-9_\-]{10,}/, "jwt"], [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "private key"],
  [/\b[A-Fa-f0-9]{64,}\b/, "long hex token"],
  [/(?:TOKEN|SECRET|API_KEY|PASSWORD|SERVER_KEY|ANON_KEY)\s*[=:]\s*["']?(?!<|CHANGE|your|placeholder|generate|same value)[A-Za-z0-9_\-]{24,}/i, "assigned secret"],
];
const TEXT_EXT = /\.(md|txt|json|ts|tsx|js|mjs|cjs|css|html|svg|py|toml|yml|yaml|sql|ps1|csv|example|nvmrc|npmrc|editorconfig|gitignore|gitattributes)$|(^|\/)(\.[a-z]+rc|\.nvmrc|\.npmrc|\.gitignore|\.gitattributes|\.editorconfig|\.python-version)$/i;
const HEX_ALLOW = /(^|\/)(package-lock\.json|ranking-parity\.json|initial\.json)$/; // lockfile integrity hashes, test fixture, public snapshot

function copyFile(rel, stage, from = root) {
  const dest = path.join(stage, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(path.join(from, rel), dest);
}
function listFiles(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? listFiles(path.join(dir, e.name), base) : [path.relative(base, path.join(dir, e.name)).replaceAll("\\", "/")]));
}
function scan(stage, label) {
  const problems = [];
  const files = listFiles(stage);
  for (const f of files) {
    if (FORBIDDEN_PATH.test(f) && !FORBIDDEN_ALLOW.test(f)) problems.push(`forbidden path: ${f}`);
    if (!TEXT_EXT.test(f)) continue;
    const text = fs.readFileSync(path.join(stage, f), "utf8");
    if (BRAND?.test(text) && !/NOTICE\.md$/.test(f)) problems.push(`tool branding in ${f}: ${text.match(BRAND)?.[0]}`);
    for (const [re, name] of SECRET_PATTERNS) {
      if (name === "long hex token" && HEX_ALLOW.test(f)) continue;
      if (re.test(text)) problems.push(`possible ${name} in ${f}`);
    }
  }
  console.log(`[${label}] scanned ${files.length} files: ${problems.length ? problems.length + " problem(s)" : "clean"}`);
  if (problems.length) { problems.slice(0, 40).forEach((p) => console.error("  - " + p)); throw new Error(`${label}: secret/forbidden-content scan failed`); }
  return files;
}
function zip(stage, zipPath) {
  fs.rmSync(zipPath, { force: true });
  const entries = fs.readdirSync(stage); // explicit top-level names: no "./" prefix inside the archive
  run("tar", ["-a", "-c", "-f", zipPath, "-C", stage, ...entries]);
  const size = fs.statSync(zipPath).size;
  const sha = createHash("sha256").update(fs.readFileSync(zipPath)).digest("hex");
  console.log(`wrote ${zipPath}\n  ${size} bytes  sha256 ${sha}`);
  return { size, sha };
}

const T = path.join(root, "deployment", "release-templates");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cinematch-release-"));
fs.mkdirSync(outDir, { recursive: true });
const summary = {};

// ================= Source archive =================
if (!only || only === "source") {
  const stage = path.join(tmp, "source", "CineMatch_AI");
  fs.mkdirSync(stage, { recursive: true });
  for (const rel of tracked) if (!DENY_SOURCE.some((re) => re.test(rel))) copyFile(rel, stage);
  fs.copyFileSync(path.join(T, "README.source.md"), path.join(stage, "README.md"));
  fs.copyFileSync(path.join(T, "env.example"), path.join(stage, ".env.example"));
  fs.copyFileSync(path.join(T, "NOTICE.md"), path.join(stage, "NOTICE.md"));
  fs.copyFileSync(path.join(T, "gitignore"), path.join(stage, ".gitignore"));
  fs.mkdirSync(path.join(stage, "docs"), { recursive: true });
  for (const d of ["DATA_SETUP.md", "BACKEND_SETUP.md", "MIGRATION_AND_EXPORT.md"]) fs.copyFileSync(path.join(T, d), path.join(stage, "docs", d));
  fs.copyFileSync(path.join(T, "README.hostinger.md"), path.join(stage, "deployment", "hostinger", "README.md"));
  fs.copyFileSync(path.join(T, "env.production.example"), path.join(stage, "deployment", "hostinger", ".env.production.example"));
  fs.writeFileSync(path.join(stage, "RELEASE_INFO.txt"), `CineMatch AI source archive\nbuilt from commit ${commit}\n`);
  const files = scan(stage, "source");
  const need = ["README.md", ".env.example", "NOTICE.md", "package.json", "package-lock.json", "apps/web-app/package.json", "backend/database/migrations/0001_core_catalogue.sql", "backend/database/migrations/0007_retention_purge.sql", "backend/edge-functions/trakt-movies.ts", "machine-learning/requirements.txt", "machine-learning/training/export_dev_catalog.py", "scripts/setup-catalogue.py", "docs/DATA_SETUP.md"];
  for (const n of need) if (!files.includes(n)) throw new Error(`source archive is missing ${n}`);
  summary.source = { files: files.length, ...zip(path.dirname(stage), path.join(outDir, "CineMatch_AI_Source_Code.zip")) };
  // the archive's single top-level folder is CineMatch_AI/
}

// ================= Hostinger deploy archive (flat Next.js project) =================
if (!only || only === "deploy") {
  const stage = path.join(tmp, "deploy", "CineMatch_AI_Hostinger_Deploy");
  fs.mkdirSync(stage, { recursive: true });
  const app = "apps/web-app/";
  const keepApp = (rel) => rel.startsWith(app + "src/") || rel.startsWith(app + "public/") || [app + "next.config.ts", app + "tsconfig.json", app + "postcss.config.mjs"].includes(rel);
  const isTest = (rel) => /\.test\.tsx?$/.test(rel) || rel.startsWith(app + "src/test/");
  for (const rel of tracked) {
    if (!keepApp(rel) || isTest(rel)) continue;
    copyFile(rel, stage); // flatten below
  }
  // flatten apps/web-app/* -> project root
  const flat = path.join(stage, "apps", "web-app");
  for (const e of fs.readdirSync(flat)) fs.renameSync(path.join(flat, e), path.join(stage, e));
  fs.rmSync(path.join(stage, "apps"), { recursive: true, force: true });

  const pkg = JSON.parse(fs.readFileSync(path.join(root, "apps/web-app/package.json"), "utf8"));
  const dev = pkg.devDependencies;
  const flatPkg = {
    name: "cinematch-ai", version: pkg.version, private: true, type: "module",
    engines: { node: ">=24.0.0 <25", npm: ">=11" },
    scripts: { build: "next build", start: "next start" },
    dependencies: pkg.dependencies,
    devDependencies: Object.fromEntries(["@tailwindcss/postcss", "tailwindcss", "typescript", "@types/node", "@types/react", "@types/react-dom"].map((k) => [k, dev[k]])),
  };
  fs.writeFileSync(path.join(stage, "package.json"), JSON.stringify(flatPkg, null, 2) + "\n");
  fs.writeFileSync(path.join(stage, ".nvmrc"), "24\n");
  fs.writeFileSync(path.join(stage, ".npmrc"), "engine-strict=true\n");
  fs.writeFileSync(path.join(stage, ".gitignore"), "node_modules/\n.next/\n.env*\n!.env.production.example\n.data/\n");
  // tsconfig: only the app, no test tooling
  const ts = JSON.parse(fs.readFileSync(path.join(stage, "tsconfig.json"), "utf8"));
  ts.exclude = ["node_modules", "**/*.test.ts", "**/*.test.tsx"];
  fs.writeFileSync(path.join(stage, "tsconfig.json"), JSON.stringify(ts, null, 2) + "\n");
  fs.copyFileSync(path.join(T, "env.production.example"), path.join(stage, ".env.production.example"));
  fs.copyFileSync(path.join(T, "README-DEPLOY.md"), path.join(stage, "README-DEPLOY.md"));
  fs.copyFileSync(path.join(T, "NOTICE.md"), path.join(stage, "NOTICE.md"));
  // lockfile for the flat project (resolved from the registry; no install scripts run)
  const lock = spawnSync(process.platform === "win32" ? "npm.cmd" : "npm", ["install", "--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd: stage, encoding: "utf8", shell: process.platform === "win32" });
  if (lock.status !== 0) throw new Error("npm install --package-lock-only failed: " + (lock.stderr || lock.stdout).slice(0, 400));
  const files = scan(stage, "deploy");
  for (const n of ["package.json", "package-lock.json", "next.config.ts", "src/app/layout.tsx", "public/sw.js", ".env.production.example", "README-DEPLOY.md"]) if (!files.includes(n)) throw new Error(`deploy archive is missing ${n}`);
  if (files.some((f) => /^catalog\/|movies\.json$|tfidf|neighbours/.test(f))) throw new Error("deploy archive must not contain MovieLens-derived catalogue files");
  summary.deploy = { files: files.length, ...zip(stage, path.join(outDir, "CineMatch_AI_Hostinger_Deploy.zip")) }; // project files sit at the archive root
}

fs.rmSync(tmp, { recursive: true, force: true });
fs.writeFileSync(path.join(outDir, "archive-summary.json"), JSON.stringify({ commit, builtAt: new Date().toISOString(), ...summary }, null, 2));
console.log(JSON.stringify(summary, null, 2));
