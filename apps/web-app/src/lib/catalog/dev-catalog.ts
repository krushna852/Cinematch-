import "server-only";
import fs from "node:fs";
import path from "node:path";
import { getEnv } from "@/lib/env";
import { SparseIndex } from "@/lib/ranking/ranker";
import { computeMapping, type MappingReport } from "./mapping";
import type { CatalogueAdapter, Movie, Page, SearchFilters } from "./types";
import { normaliseQuery, titleScore } from "./text";
import { artworkFor } from "@/lib/trakt/service";

interface RawMovie {
  id: number;
  title: string;
  year: number | null;
  genres: string[];
  tmdbId: number | null;
  avgRating: number | null;
  ratingCount: number;
  imdbId?: number | null;
  ratingHistogram?: number[];
  communityTags?: string[];
}

export class DevCatalogMissingError extends Error {
  constructor(dir: string) {
    super(
      `Development catalogue not found at ${dir}. Run: machine-learning\\.venv\\Scripts\\python.exe -m training.export_dev_catalog ` +
        `--data <ml-latest-small dir> --out data/processed/dev-catalog (see README, "Data").`,
    );
    this.name = "DevCatalogMissingError";
  }
}

export interface DevCatalogData {
  adapter: CatalogueAdapter;
  index: SparseIndex;
  movies: Movie[];
  popHat: Float64Array;
  years: Float64Array;
  neighbours: Map<number, [number, number][]>;
  explorationRows: number[];
  mapping: MappingReport;
}

/** Bayesian weighted rating WR = v/(v+m)*R + m/(v+m)*C, m = 80th percentile of vote count. */
export function computePopHat(movies: { avgRating: number | null; ratingCount: number }[]): Float64Array {
  const counts = movies.map((m) => m.ratingCount).filter((c) => c > 0).sort((a, b) => a - b);
  const m = Math.max(counts[Math.floor(counts.length * 0.8)] ?? 1, 1);
  let sum = 0;
  let n = 0;
  for (const x of movies) {
    if (x.avgRating != null && x.ratingCount > 0) {
      sum += x.avgRating * x.ratingCount;
      n += x.ratingCount;
    }
  }
  const c = n ? sum / n : 3;
  const raw = movies.map((x) => {
    const v = x.ratingCount;
    const r = x.avgRating ?? c;
    const wr = (v / (v + m)) * r + (m / (v + m)) * c;
    return wr * Math.log1p(v);
  });
  const lo = Math.min(...raw);
  const hi = Math.max(...raw);
  return Float64Array.from(raw, (v) => (hi > lo ? (v - lo) / (hi - lo) : 0));
}

function load(dir: string): DevCatalogData {
  if (!fs.existsSync(path.join(dir, "movies.json"))) throw new DevCatalogMissingError(dir);
  const raw: RawMovie[] = JSON.parse(fs.readFileSync(path.join(dir, "movies.json"), "utf-8"));
  const csr = JSON.parse(fs.readFileSync(path.join(dir, "tfidf-csr.json"), "utf-8"));
  const nb: Record<string, [number, number][]> = JSON.parse(fs.readFileSync(path.join(dir, "neighbours.json"), "utf-8"));

  const mapping = computeMapping(raw);
  const statusOf = new Map(mapping.entries.map((e) => [e.id, e.status]));
  const movies: Movie[] = raw.map((r) => ({
    ...r,
    syncStatus: statusOf.get(r.id) ?? "no_tmdb_link",
    posterPath: null, // no TMDB enrichment yet: cards use the branded fallback (measured separately)
    altPosterPath: null,
    backdropPath: null,
    overview: null,
    source: "movielens-dev",
    artwork: artworkFor(r),
  }));
  const index = new SparseIndex({
    ids: csr.ids,
    nCols: csr.nCols,
    indptr: Int32Array.from(csr.indptr),
    indices: Int32Array.from(csr.indices),
    data: Float32Array.from(csr.data),
  });
  if (index.size !== movies.length || movies.some((m, i) => csr.ids[i] !== m.id)) throw new Error("dev catalogue files are inconsistent");

  const byId = new Map(movies.map((m) => [m.id, m]));
  const norm = movies.map((m) => normaliseQuery(m.title));
  const popHat = computePopHat(movies);
  const popOf = new Map(movies.map((m, i) => [m.id, popHat[i]]));
  const genres = [...new Set(movies.flatMap((m) => m.genres))].sort();
  const neighbours = new Map(Object.entries(nb).map(([k, v]) => [Number(k), v]));
  const years = Float64Array.from(movies, (m) => m.year ?? Number.NaN);
  // Quality-filtered exploration pool: enough ratings and a decent average (stands in for "Bayesian rating >= 6.5").
  const explorationRows = movies.flatMap((m, i) => (m.ratingCount >= 10 && (m.avgRating ?? 0) >= 3.6 ? [i] : []));

  const popular: CatalogueAdapter["popular"] = (limit, o = {}) =>
    movies
      .filter(
        (m) =>
          (!o.genre || m.genres.includes(o.genre)) &&
          (o.minYear == null || (m.year ?? 0) >= o.minYear) &&
          (o.maxYear == null || (m.year ?? 9999) <= o.maxYear) &&
          m.ratingCount >= (o.minRatings ?? 20),
      )
      .sort((a, b) => (popOf.get(b.id) ?? 0) - (popOf.get(a.id) ?? 0) || a.id - b.id)
      .slice(0, limit);

  const adapter: CatalogueAdapter = {
    mode: "dev-fixture",
    size: () => movies.length,
    get: (id) => byId.get(id) ?? null,
    genres: () => genres,
    popular,
    search(f: SearchFilters): Page<Movie> {
      const q = normaliseQuery(f.q ?? "");
      const scored: { m: Movie; s: number }[] = [];
      movies.forEach((m, i) => {
        if (f.genres?.length && !f.genres.every((g) => m.genres.includes(g))) return;
        if (f.yearFrom != null && (m.year ?? 0) < f.yearFrom) return;
        if (f.yearTo != null && (m.year ?? 9999) > f.yearTo) return;
        if (f.minRating != null && (m.avgRating ?? 0) < f.minRating) return;
        if (f.minVotes != null && m.ratingCount < f.minVotes) return;
        const s = q ? titleScore(norm[i], q) : 1;
        if (s > 0) scored.push({ m, s });
      });
      const sort = f.sort ?? (q ? "relevance" : "popularity");
      scored.sort((a, b) => {
        if (sort === "rating") return (b.m.avgRating ?? 0) - (a.m.avgRating ?? 0) || a.m.id - b.m.id;
        if (sort === "year") return (b.m.year ?? 0) - (a.m.year ?? 0) || a.m.id - b.m.id;
        const rel = sort === "relevance" ? b.s - a.s : 0;
        return rel || (popOf.get(b.m.id) ?? 0) - (popOf.get(a.m.id) ?? 0) || a.m.id - b.m.id;
      });
      const offset = f.offset ?? 0;
      const limit = Math.min(f.limit ?? 24, 60);
      const items = scored.slice(offset, offset + limit).map((x) => x.m);
      return { items, total: scored.length, nextOffset: offset + limit < scored.length ? offset + limit : null };
    },
    suggest: (q, limit = 6) => adapter.search({ q, limit, sort: "relevance" }).items,
    similar(id, limit = 20) {
      return (neighbours.get(id) ?? [])
        .filter(([nid, score]) => nid !== id && score > 0)
        .slice(0, limit)
        .map(([nid, score]) => ({ movie: byId.get(nid)!, score }))
        .filter((x) => x.movie);
    },
  };
  return { adapter, index, movies, popHat, years, neighbours, explorationRows, mapping };
}

const g = globalThis as unknown as { __cmDevCatalog?: DevCatalogData };

export function getDevCatalog(): DevCatalogData {
  if (!g.__cmDevCatalog) {
    const dir = path.resolve(/*turbopackIgnore: true*/ process.cwd(), getEnv().DEV_CATALOG_DIR);
    g.__cmDevCatalog = load(dir);
  }
  return g.__cmDevCatalog;
}

export function getCatalog(): CatalogueAdapter {
  return getDevCatalog().adapter;
}
