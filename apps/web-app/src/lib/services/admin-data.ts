import "server-only";
import fs from "node:fs";
import path from "node:path";
import { getDevCatalog } from "@/lib/catalog/dev-catalog";
import { getEnv } from "@/lib/env";
import { MODEL_VERSION } from "@/lib/services/feed";
import { loadEvaluation } from "@/lib/services/evaluation";
import { getAdminRepo, getBackend, getRepo } from "@/lib/store/backend";

const repoRoot = () => path.resolve(/*turbopackIgnore: true*/ process.cwd(), "../..");
const tmdbDir = () => path.join(repoRoot(), "data/tmdb-cache");

function readJsonl<T>(file: string): T[] {
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf-8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as T);
}

export function catalogueSummary() {
  const { movies } = getDevCatalog();
  const genreCounts = new Map<string, number>();
  for (const m of movies) for (const g of m.genres) genreCounts.set(g, (genreCounts.get(g) ?? 0) + 1);
  const years = movies.map((m) => m.year).filter((y): y is number => y != null);
  return {
    source: "MovieLens ml-latest-small (development fixture, read-only)",
    editable: false,
    movies: movies.length,
    withYear: years.length,
    yearRange: years.length ? [Math.min(...years), Math.max(...years)] : null,
    withoutRatings: movies.filter((m) => m.ratingCount === 0).length,
    withRealPoster: movies.filter((m) => m.posterPath).length,
    genres: [...genreCounts].sort((a, b) => b[1] - a[1]).map(([genre, n]) => ({ genre, n })),
    topByRatings: [...movies].sort((a, b) => b.ratingCount - a.ratingCount || a.id - b.id).slice(0, 15).map((m) => ({ id: m.id, title: m.title, year: m.year, ratings: m.ratingCount })),
  };
}

interface TmdbRecord {
  tmdb_id: number;
  movie_id: number;
  title: string | null;
  poster_path: string | null;
  backdrop_path: string | null;
  trailers: unknown[];
  year_mismatch?: boolean;
  fetched_at: string;
  expires_at: string;
}
interface TmdbFailure {
  tmdb_id: number;
  movie_id: number;
  reason: string;
  retry?: boolean;
}

export function syncStatus() {
  const dir = tmdbDir();
  const ok = readJsonl<TmdbRecord>(path.join(dir, "ok.jsonl"));
  const failed = readJsonl<TmdbFailure>(path.join(dir, "failed.jsonl"));
  const checkpoint = fs.existsSync(path.join(dir, "checkpoint.json")) ? (JSON.parse(fs.readFileSync(path.join(dir, "checkpoint.json"), "utf-8")) as Record<string, number>) : null;
  const env = getEnv();
  return {
    hasRun: ok.length + failed.length > 0,
    tokenConfigured: !!env.TMDB_READ_ACCESS_TOKEN,
    termsAcknowledged: process.env.TMDB_TERMS_ACK === "display-only-noncommercial",
    termsNote: "TMDB terms forbid ML-training use and commercial use without a written agreement. TMDB data is display-only.",
    enriched: ok.length,
    failedPermanent: failed.filter((f) => !f.retry).length,
    failedTransient: failed.filter((f) => f.retry).length,
    lastRun: checkpoint,
    expired: ok.filter((r) => Date.parse(r.expires_at) < Date.now()).length,
    failures: failed.slice(-20).map((f) => ({ tmdbId: f.tmdb_id, movieId: f.movie_id, reason: f.reason, retry: !!f.retry })),
    howToRun: "python -m enrichment.run_tmdb_enrichment (from machine-learning/, outside the web app)",
  };
}

export function mediaHealth() {
  const ok = readJsonl<TmdbRecord>(path.join(tmdbDir(), "ok.jsonl"));
  const n = ok.length;
  const pct = (x: number) => (n ? Math.round((1000 * x) / n) / 10 : null);
  return {
    hasData: n > 0,
    records: n,
    poster: { with: ok.filter((r) => r.poster_path).length, pct: pct(ok.filter((r) => r.poster_path).length) },
    backdrop: { with: ok.filter((r) => r.backdrop_path).length, pct: pct(ok.filter((r) => r.backdrop_path).length) },
    trailer: { with: ok.filter((r) => r.trailers?.length).length, pct: pct(ok.filter((r) => r.trailers?.length).length) },
    visualFallbackNeeded: ok.filter((r) => !r.poster_path).length,
    yearMismatches: ok.filter((r) => r.year_mismatch).length,
    missingPoster: ok.filter((r) => !r.poster_path).slice(0, 20).map((r) => ({ movieId: r.movie_id, title: r.title })),
    note: "Real poster coverage is counted from TMDB records. Branded fallback guarantees a visual for every card regardless.",
  };
}

export async function engagementSummary() {
  const r = getAdminRepo();
  const week = 7 * 86400;
  return { windowDays: 7, byType: await r.eventsByType(week), perDay: await r.eventsByDay(14), bySurface: await r.eventsBySurface(week) };
}

export async function searchSummary() {
  const r = getAdminRepo();
  return {
    searchClicks: await r.eventsBySurface(30 * 86400, "search_click"),
    note: "Search queries are not logged on purpose (privacy). Only clicks on search results are recorded as events.",
  };
}

export function modelRegistry() {
  const evalResults = loadEvaluation();
  const ablationPath = path.join(repoRoot(), "docs/academic-report/results/ablation-study.json");
  const ablation = fs.existsSync(ablationPath) ? (JSON.parse(fs.readFileSync(ablationPath, "utf-8")) as { selected: Record<string, string>; finals: Record<string, { test: { "ndcg@10": number } }>; tuned_v2_config: Record<string, unknown> }) : null;
  return {
    active: { version: MODEL_VERSION, kind: "content TF-IDF + interest vector hybrid (TypeScript runtime)", source: "src/lib/ranking + dev catalogue exported by machine-learning/training" },
    evaluation: evalResults ? { dataset: evalResults.dataset, selectedConfig: evalResults.selected_hybrid_config } : null,
    ablation: ablation ? { selected: ablation.selected, tunedV2Config: ablation.tuned_v2_config, finalsTestNdcg10: Object.fromEntries(Object.entries(ablation.finals).map(([k, v]) => [k, v.test["ndcg@10"]])) } : null,
    promotion: "Not automated. A tuned configuration is promoted only by changing DEFAULT_CONFIG in code after review; the audit log records settings changes, not model changes.",
  };
}

export async function systemHealth() {
  const env = getEnv();
  let dbOk = false;
  try {
    dbOk = await getRepo().ping();
  } catch {
    dbOk = false;
  }
  return {
    asOf: new Date().toISOString(),
    appEnv: env.APP_ENV,
    dataMode: env.DATA_MODE,
    authProvider: env.AUTH_PROVIDER,
    checks: {
      dataBackend: dbOk ? `ok (${getBackend().kind})` : `failing (${getBackend().kind})`,
      catalogue: (() => {
        try {
          return getDevCatalog().movies.length > 0 ? "ok" : "empty";
        } catch {
          return "missing";
        }
      })(),
      insforge: env.INSFORGE_BASE_URL ? "configured, not verified" : "not configured",
      tmdb: env.TMDB_READ_ACCESS_TOKEN ? "token configured, not verified" : "not configured",
    },
    tableRows: await getAdminRepo().dbCounts(),
    notVerified: ["InsForge connectivity", "TMDB connectivity", "database size vs quota"],
    nodeVersion: process.version,
    uptimeSeconds: Math.round(process.uptime()),
  };
}
