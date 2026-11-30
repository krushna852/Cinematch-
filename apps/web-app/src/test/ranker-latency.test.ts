// @vitest-environment node
/**
 * Recommendation latency benchmark for the in-process TypeScript ranker (the production request-time path).
 *
 * What is measured: `recommend()` for one request (score all rows, MMR re-rank, exploration, reasons) on the REAL MovieLens
 * latest-small TF-IDF matrix (9,742 films) when `data/processed/dev-catalog` exists on this machine, and always on a synthetic
 * matrix of the same shape (so the budget is enforced in a clean checkout too). Profiles: 0, 5, 30 and 200 weighted events.
 * What is NOT measured: HTTP, JSON, the repository, the network, or any database. Budgets are deliberately loose (shared machine,
 * Vitest workers in parallel); the numbers worth quoting are in the JSON written when BENCH_WRITE=1.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, recommend, SparseIndex } from "@/lib/ranking/ranker";
import type { RankEvent, SparseCsr } from "@/lib/ranking/types";

const REAL_DIR = path.resolve(import.meta.dirname, "../../../../data/processed/dev-catalog");
const RESULTS = path.resolve(import.meta.dirname, "../../../../docs/academic-report/results/ranker-latency.json");
const WARMUP = 5;
const RUNS = 60;
const P95_BUDGET_MS = 250;

function synthetic(rows: number, cols: number, nnzPerRow: number): SparseCsr {
  let s = 12345;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const indptr = new Int32Array(rows + 1);
  const indices: number[] = [];
  const data: number[] = [];
  for (let r = 0; r < rows; r++) {
    const set = new Set<number>();
    while (set.size < nnzPerRow) set.add(Math.floor(rnd() * cols));
    const cs = [...set].sort((a, b) => a - b);
    const norm = Math.sqrt(cs.length);
    for (const c of cs) {
      indices.push(c);
      data.push(1 / norm);
    }
    indptr[r + 1] = indices.length;
  }
  return { ids: Array.from({ length: rows }, (_, i) => i + 1), nCols: cols, indptr, indices: Int32Array.from(indices), data: Float32Array.from(data) };
}

function loadReal(): { csr: SparseCsr; ratingCount: number[] } | null {
  if (!fs.existsSync(path.join(REAL_DIR, "tfidf-csr.json"))) return null;
  const c = JSON.parse(fs.readFileSync(path.join(REAL_DIR, "tfidf-csr.json"), "utf8"));
  const m = JSON.parse(fs.readFileSync(path.join(REAL_DIR, "movies.json"), "utf8")) as { ratingCount: number }[];
  return { csr: { ids: c.ids, nCols: c.nCols, indptr: Int32Array.from(c.indptr), indices: Int32Array.from(c.indices), data: Float32Array.from(c.data) }, ratingCount: m.map((x) => x.ratingCount) };
}

function percentile(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]!;
}

function measure(csr: SparseCsr, ratingCount: number[]) {
  const idx = new SparseIndex(csr);
  const n = idx.size;
  const maxCount = Math.max(...ratingCount, 1);
  const popHat = Float64Array.from(ratingCount, (c) => Math.log1p(c) / Math.log1p(maxCount));
  const years = Float64Array.from({ length: n }, (_, i) => 1960 + (i % 60));
  const explorationRows = Array.from({ length: n }, (_, i) => i).filter((i) => ratingCount[i]! >= 10).slice(0, 2000);
  const out: Record<string, { p50: number; p95: number; p99: number; max: number }> = {};
  for (const size of [0, 5, 30, 200]) {
    const events: RankEvent[] = Array.from({ length: size }, (_, i) => ({ movieId: csr.ids[(i * 37) % n]!, weight: i % 5 === 0 ? -2 : 3, ts: 1_700_000_000 + i * 60 }));
    const run = () =>
      recommend({
        events, idx, popHat, years, refYear: 2018, cfg: DEFAULT_CONFIG, nPositive: events.filter((e) => e.weight > 0).length,
        k: 20, mmrLambda: 0.7, explorationRows: size >= 3 ? explorationRows : undefined, explorationShare: 0.1, seed: 1,
      });
    for (let i = 0; i < WARMUP; i++) run();
    const t: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      const a = performance.now();
      const r = run();
      t.push(performance.now() - a);
      expect(r.length).toBe(20);
    }
    t.sort((a, b) => a - b);
    out[`events_${size}`] = { p50: +percentile(t, 50).toFixed(2), p95: +percentile(t, 95).toFixed(2), p99: +percentile(t, 99).toFixed(2), max: +t[t.length - 1]!.toFixed(2) };
  }
  return out;
}

describe("ranker latency (in-process, one request)", () => {
  const results: Record<string, unknown> = {};

  it("synthetic matrix of the MovieLens shape stays inside the budget", () => {
    const csr = synthetic(9742, 8000, 14);
    const r = measure(csr, Array.from({ length: 9742 }, (_, i) => (i * 7) % 300));
    results.synthetic_9742x8000 = r;
    for (const [k, v] of Object.entries(r)) expect(v.p95, k).toBeLessThan(P95_BUDGET_MS);
  });

  it("real MovieLens latest-small matrix (when present on this machine) stays inside the budget", () => {
    const real = loadReal();
    if (!real) {
      expect(fs.existsSync(path.join(REAL_DIR, "tfidf-csr.json"))).toBe(false); // absence is the only reason to take this path
      return;
    }
    const r = measure(real.csr, real.ratingCount);
    results.real_movielens_latest_small = { rows: real.csr.ids.length, nnz: real.csr.indices.length, ...r };
    for (const [k, v] of Object.entries(r)) expect(v.p95, k).toBeLessThan(P95_BUDGET_MS);
  });

  it("writes the numbers when BENCH_WRITE=1", () => {
    if (process.env.BENCH_WRITE === "1") {
      fs.writeFileSync(RESULTS, JSON.stringify({ measuredAt: new Date().toISOString(), node: process.version, runsPerProfile: RUNS, results }, null, 2));
    }
    expect(Object.keys(results).length).toBeGreaterThan(0);
  });
});
