/**
 * Resumable applier for the MovieLens catalogue import produced by `machine-learning/enrichment/catalogue_import.py`.
 *
 * Safety properties (all unit-tested against a real PostgreSQL engine, PGlite):
 *  - every chunk's SHA-256 is verified against the manifest before it runs (a tampered or stale file stops the import);
 *  - chunks are idempotent upserts, so re-running a half-finished import is safe;
 *  - a checkpoint file records each finished chunk (atomic write), so a crash resumes at the first unfinished chunk;
 *  - the guard `assertImportTarget` refuses the production-candidate project and any project the owner has not named.
 *
 * Nothing here talks to TMDB, and nothing here knows how to reach InsForge: the caller supplies `exec`.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/** The production-candidate project. It is not an import target unless the owner explicitly approves it in writing. */
export const PRODUCTION_CANDIDATE_PROJECT_ID = "4150f68c-7e53-40ac-b523-6e1778a213b9";

export type ChunkEntry = { file: string; rows: number; sha256: string };
export type ImportManifest = { chunks: ChunkEntry[]; report: Record<string, unknown> };
export type ImportResult = { applied: string[]; skipped: string[]; rows: number };

export class ImportError extends Error {
  readonly code: "manifest_missing" | "checksum_mismatch" | "chunk_failed" | "unsafe_target";
  constructor(code: "manifest_missing" | "checksum_mismatch" | "chunk_failed" | "unsafe_target", message: string) {
    super(message);
    this.code = code;
  }
}

export function assertImportTarget(projectId: string | undefined, approvedProjectId: string | undefined): void {
  if (!projectId || !approvedProjectId) throw new ImportError("unsafe_target", "an explicit project id and an owner-approved project id are both required");
  if (projectId.toLowerCase() === PRODUCTION_CANDIDATE_PROJECT_ID) throw new ImportError("unsafe_target", "refusing to write to the production-candidate project");
  if (projectId !== approvedProjectId) throw new ImportError("unsafe_target", "project id does not match the owner-approved project id");
}

const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

export function loadManifest(dir: string): ImportManifest {
  const p = path.join(dir, "manifest.json");
  if (!fs.existsSync(p)) throw new ImportError("manifest_missing", `no manifest.json in ${dir}; run the Python builder first`);
  return JSON.parse(fs.readFileSync(p, "utf8")) as ImportManifest;
}

function readCheckpoint(file: string): Record<string, string> {
  try {
    const j = JSON.parse(fs.readFileSync(file, "utf8")) as { done?: Record<string, string> };
    return j.done ?? {};
  } catch {
    return {};
  }
}

function writeCheckpoint(file: string, done: Record<string, string>): void {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ done }, null, 2));
  fs.renameSync(tmp, file);
}

export async function applyCatalogue(opts: {
  dir: string;
  exec: (sql: string, file: string) => Promise<void>;
  checkpointPath: string;
  /** Called after a failed chunk, before the error propagates; an engine that keeps a failed explicit transaction open must roll back here. */
  recover?: () => Promise<void>;
  onProgress?: (file: string, index: number, total: number) => void;
}): Promise<ImportResult> {
  const manifest = loadManifest(opts.dir);
  // verify everything first, so a bad file is found before any write
  const bodies = manifest.chunks.map((c) => {
    const body = fs.readFileSync(path.join(opts.dir, c.file), "utf8");
    if (sha(body) !== c.sha256) throw new ImportError("checksum_mismatch", `${c.file} does not match the manifest checksum`);
    return body;
  });
  const done = readCheckpoint(opts.checkpointPath);
  const result: ImportResult = { applied: [], skipped: [], rows: 0 };
  for (const [i, c] of manifest.chunks.entries()) {
    if (done[c.file] === c.sha256) {
      result.skipped.push(c.file);
      continue;
    }
    opts.onProgress?.(c.file, i + 1, manifest.chunks.length);
    try {
      await opts.exec(bodies[i]!, c.file);
    } catch (e) {
      await opts.recover?.().catch(() => undefined);
      throw new ImportError("chunk_failed", `${c.file} failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    done[c.file] = c.sha256;
    writeCheckpoint(opts.checkpointPath, done);
    result.applied.push(c.file);
    result.rows += c.rows;
  }
  return result;
}
