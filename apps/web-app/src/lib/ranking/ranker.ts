import type { RankConfig, RankEvent, RecommendedItem, SparseCsr } from "./types";

export const DEFAULT_CONFIG: RankConfig = {
  wPos: 0.55,
  wNeg: 0.25,
  wPop: 0.2, // selected on the validation window (see docs/academic-report/results)
  wRec: 0.0,
  orderDecay: 0.9,
  tauHours: 72,
  coldBlendN: 3,
};

const LN2 = Math.LN2;

/** Spec 4.4 event weights. Ratings map 0.5 -> -3 and 5 -> +3. */
export function eventWeight(type: string, value?: number): number {
  switch (type) {
    case "click":
    case "detail_view":
      return 1.0;
    case "trailer_play":
      return 1.5;
    case "watchlist_add":
      return 2.5;
    case "like":
      return 3.0;
    case "watched":
      return 2.0;
    case "provider_click":
      return 2.0;
    case "not_interested":
      return -3.0;
    case "dislike":
      return -2.0;
    case "rate":
      return ratingWeight(value ?? 2.75);
    default:
      return 0;
  }
}

export function ratingWeight(rating: number): number {
  return (3 * (rating - 2.75)) / 2.25;
}

export class SparseIndex {
  readonly rowOf = new Map<number, number>();
  constructor(readonly m: SparseCsr) {
    m.ids.forEach((id, i) => this.rowOf.set(id, i));
  }
  get size(): number {
    return this.m.ids.length;
  }
  /** Add `scale * row` into dense accumulator `u`. */
  addRow(u: Float64Array, row: number, scale: number): void {
    const { indptr, indices, data } = this.m;
    for (let p = indptr[row]; p < indptr[row + 1]; p++) u[indices[p]] += scale * data[p];
  }
  dotRowDense(row: number, u: Float64Array): number {
    const { indptr, indices, data } = this.m;
    let s = 0;
    for (let p = indptr[row]; p < indptr[row + 1]; p++) s += data[p] * u[indices[p]];
    return s;
  }
  dotRows(a: number, b: number): number {
    const { indptr, indices, data } = this.m;
    let i = indptr[a];
    let j = indptr[b];
    const ie = indptr[a + 1];
    const je = indptr[b + 1];
    let s = 0;
    while (i < ie && j < je) {
      if (indices[i] === indices[j]) s += data[i++] * data[j++];
      else if (indices[i] < indices[j]) i++;
      else j++;
    }
    return s;
  }
}

function normalise(u: Float64Array): boolean {
  let n = 0;
  for (let i = 0; i < u.length; i++) n += u[i] * u[i];
  n = Math.sqrt(n);
  if (n === 0) return false;
  for (let i = 0; i < u.length; i++) u[i] /= n;
  return true;
}

/** Recency-weighted positive / negative interest vectors (L2-normalised). Mirrors evaluation/rankers.py. */
export function interestVectors(events: RankEvent[], idx: SparseIndex, cfg: Pick<RankConfig, "orderDecay" | "tauHours">) {
  const sorted = events
    .filter((e) => idx.rowOf.has(e.movieId))
    .map((e, i) => ({ ...e, i }))
    .sort((a, b) => a.ts - b.ts || a.i - b.i);
  const n = sorted.length;
  let maxTs = 0;
  for (const e of sorted) maxTs = Math.max(maxTs, e.ts);
  const pos = new Float64Array(idx.m.nCols);
  const neg = new Float64Array(idx.m.nCols);
  sorted.forEach((e, k) => {
    let w = e.weight;
    if (cfg.tauHours) w *= Math.exp((-LN2 * ((maxTs - e.ts) / 3600)) / cfg.tauHours);
    if (cfg.orderDecay < 1) w *= Math.pow(cfg.orderDecay, n - 1 - k);
    const row = idx.rowOf.get(e.movieId)!;
    if (w > 0) idx.addRow(pos, row, w);
    else if (w < 0) idx.addRow(neg, row, -w);
  });
  return { pos: normalise(pos) ? pos : null, neg: normalise(neg) ? neg : null };
}

export interface ScoreInput {
  events: RankEvent[];
  idx: SparseIndex;
  popHat: ArrayLike<number>;
  years: ArrayLike<number>;
  refYear: number;
  cfg?: RankConfig;
  /** Number of "positive" events used for the cold-start blend (rating >= 4 in the Python reference). */
  nPositive?: number;
}

/** Hybrid score for every catalogue row (same math as HybridRanker.score in Python). */
export function scoreAll(input: ScoreInput): Float64Array {
  const cfg = input.cfg ?? DEFAULT_CONFIG;
  const { idx, popHat, years, refYear } = input;
  const { pos, neg } = interestVectors(input.events, idx, cfg);
  const nPos = input.nPositive ?? input.events.filter((e) => e.weight > 0).length;
  const alpha = cfg.coldBlendN ? Math.min(1, nPos / cfg.coldBlendN) : 1;
  const out = new Float64Array(idx.size);
  for (let r = 0; r < idx.size; r++) {
    const cp = pos ? idx.dotRowDense(r, pos) : 0;
    const cn = neg ? Math.max(0, idx.dotRowDense(r, neg)) : 0;
    const y = Number.isNaN(years[r]) ? refYear - 30 : years[r];
    const rec = Math.exp(-Math.max(refYear - y, 0) / 5);
    const personal = cfg.wPos * cp - cfg.wNeg * cn;
    out[r] = alpha * personal + cfg.wPop * popHat[r] + cfg.wRec * rec + (1 - alpha) * (cfg.wPop + cfg.wPos) * popHat[r];
  }
  return out;
}

/** Deterministic top-k: score desc, then row index asc (matches np.lexsort tie-break). */
export function topK(scores: ArrayLike<number>, k: number, excluded: Set<number>): number[] {
  const rows: number[] = [];
  for (let r = 0; r < scores.length; r++) if (!excluded.has(r) && Number.isFinite(scores[r])) rows.push(r);
  rows.sort((a, b) => scores[b] - scores[a] || a - b);
  return rows.slice(0, k);
}

/** Maximal Marginal Relevance re-rank over the top `pool` candidates. */
export function mmr(scores: ArrayLike<number>, idx: SparseIndex, excluded: Set<number>, lambda: number, k: number, pool = 100): number[] {
  const cand = topK(scores, pool, excluded);
  if (!cand.length) return [];
  let lo = Infinity;
  let hi = -Infinity;
  for (const c of cand) {
    lo = Math.min(lo, scores[c]);
    hi = Math.max(hi, scores[c]);
  }
  const norm = (c: number) => (hi > lo ? (scores[c] - lo) / (hi - lo) : 1);
  const chosen: number[] = [];
  const remaining = [...cand];
  while (remaining.length && chosen.length < k) {
    let best = -1;
    let bestVal = -Infinity;
    remaining.forEach((c, j) => {
      const red = chosen.reduce((m, o) => Math.max(m, idx.dotRows(c, o)), 0);
      const val = lambda * norm(c) - (1 - lambda) * red;
      if (val > bestVal + 1e-12) {
        best = j;
        bestVal = val;
      }
    });
    chosen.push(remaining.splice(best, 1)[0]);
  }
  return chosen;
}

/** Small seeded PRNG (mulberry32) so exploration is reproducible in tests. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface RecommendOptions extends ScoreInput {
  k: number;
  excludeIds?: Iterable<number>;
  mmrLambda?: number;
  /** Eligible exploration pool (quality-filtered rows); share of slots is explorationShare. */
  explorationRows?: number[];
  explorationShare?: number;
  seed?: number;
  /** Ids to suppress (repeat suppression: shown >=3 times without interaction). */
  suppressIds?: Iterable<number>;
}

export function recommend(opts: RecommendOptions): RecommendedItem[] {
  const { idx, k } = opts;
  const excluded = new Set<number>();
  for (const id of [...(opts.excludeIds ?? []), ...(opts.suppressIds ?? []), ...opts.events.map((e) => e.movieId)]) {
    const r = idx.rowOf.get(id);
    if (r !== undefined) excluded.add(r);
  }
  const scores = scoreAll(opts);
  const nExplore = opts.explorationRows?.length ? Math.round(k * (opts.explorationShare ?? 0.1)) : 0;
  const nMain = k - nExplore;
  const main = opts.mmrLambda != null ? mmr(scores, idx, excluded, opts.mmrLambda, nMain) : topK(scores, nMain, excluded);

  const liked = opts.events.filter((e) => e.weight > 0 && idx.rowOf.has(e.movieId));
  const hasProfile = liked.length > 0;
  const items: RecommendedItem[] = main.map((r) => {
    let source: number | null = null;
    let bestSim = 0.05;
    for (const e of liked) {
      const sim = idx.dotRows(r, idx.rowOf.get(e.movieId)!) * e.weight;
      if (sim > bestSim) {
        bestSim = sim;
        source = e.movieId;
      }
    }
    return {
      movieId: idx.m.ids[r],
      score: scores[r],
      reasonCode: source != null ? "because_liked" : hasProfile ? "new_for_you" : "popular",
      sourceMovieId: source,
    };
  });

  if (nExplore && opts.explorationRows) {
    const rnd = seededRandom(opts.seed ?? 42);
    const taken = new Set([...excluded, ...main]);
    const pool = opts.explorationRows.filter((r) => !taken.has(r));
    for (let n = 0; n < nExplore && pool.length; n++) {
      const [r] = pool.splice(Math.floor(rnd() * pool.length), 1);
      // Exploration items are spread through the list instead of appended as a block.
      const at = Math.min(items.length, Math.floor(((n + 1) * items.length) / (nExplore + 1)));
      items.splice(at, 0, { movieId: idx.m.ids[r], score: scores[r], reasonCode: "exploring", sourceMovieId: null });
    }
  }
  return items;
}
