import "server-only";
import { getDevCatalog } from "@/lib/catalog/dev-catalog";
import type { Movie } from "@/lib/catalog/types";
import { DEFAULT_CONFIG, recommend } from "@/lib/ranking/ranker";
import type { ReasonCode } from "@/lib/ranking/types";
import type { Identity } from "@/lib/security/identity";
import { isEnabled } from "@/lib/services/flags";
import { getRepo } from "@/lib/store/backend";

export interface FeedItem {
  movie: Movie;
  score: number;
  reasonCode: ReasonCode;
  reasonText: string;
  sourceMovieId: number | null;
}

export interface Feed {
  items: FeedItem[];
  personalised: boolean;
  eventCount: number;
  modelVersion: string;
}

export const MODEL_VERSION = "content-tfidf-0.1.0+hybrid-v1";

export function reasonText(code: ReasonCode, source: Movie | null): string {
  switch (code) {
    case "because_liked":
      return source ? `Because you liked ${source.title}` : "Because of your recent picks";
    case "exploring":
      return "Exploring something new";
    case "new_for_you":
      return "Picked for you";
    default:
      return "Popular picks";
  }
}

/** Ranks the full dev catalogue for a subject. Pure ranking math lives in lib/ranking. */
export async function buildFeed(identity: Identity, opts: { limit?: number; extraExclude?: number[]; seed?: number } = {}): Promise<Feed> {
  const cat = getDevCatalog();
  const repo = getRepo();
  const subject = identity.subject;
  const events = subject ? await repo.rankEvents(subject) : [];
  const exclude = subject ? [...(await repo.hiddenIds(subject)), ...(await repo.watchedIds(subject))] : [];
  const nPositive = events.filter((e) => e.weight > 0).length;
  const maxYear = Math.max(...cat.movies.map((m) => m.year ?? 0));
  const recs = recommend({
    events,
    idx: cat.index,
    popHat: cat.popHat,
    years: cat.years,
    refYear: maxYear,
    cfg: DEFAULT_CONFIG,
    nPositive,
    k: opts.limit ?? 20,
    excludeIds: [...exclude, ...(opts.extraExclude ?? [])],
    mmrLambda: await isEnabled("feed_mmr") ? 0.7 : undefined,
    explorationRows: nPositive >= 3 && await isEnabled("feed_exploration") ? cat.explorationRows : undefined,
    explorationShare: 0.1,
    seed: opts.seed ?? Math.floor(Date.now() / 86_400_000), // stable within a day
  });
  const items = recs.map((r) => {
    const movie = cat.adapter.get(r.movieId)!;
    const source = r.sourceMovieId != null ? cat.adapter.get(r.sourceMovieId) : null;
    return { movie, score: r.score, reasonCode: r.reasonCode, reasonText: reasonText(r.reasonCode, source), sourceMovieId: r.sourceMovieId };
  });
  return { items, personalised: nPositive > 0, eventCount: events.length, modelVersion: MODEL_VERSION };
}

export interface Rail {
  id: string;
  title: string;
  reason: string;
  items: Movie[];
}

/** Cold-start rails for the homepage. Contents are computed from the catalogue, never invented. */
export function buildHomeRails(): { hero: Movie[]; rails: Rail[] } {
  const { adapter } = getDevCatalog();
  const popular = adapter.popular(40, { minRatings: 50 });
  const rails: Rail[] = [
    { id: "popular", title: "Popular with the community", reason: "Weighted rating x log(votes) from the dataset", items: popular.slice(0, 20) },
    { id: "modern", title: "Modern favourites", reason: "Released 2010 or later", items: adapter.popular(20, { minYear: 2010, minRatings: 30 }) },
    { id: "classics", title: "Timeless classics", reason: "Released before 1980", items: adapter.popular(20, { maxYear: 1979, minRatings: 30 }) },
  ];
  for (const genre of ["Drama", "Comedy", "Science Fiction", "Sci-Fi", "Thriller", "Animation", "Crime"]) {
    if (!adapter.genres().includes(genre)) continue;
    rails.push({ id: `genre-${genre.toLowerCase()}`, title: genre, reason: `Top ${genre} titles`, items: adapter.popular(20, { genre, minRatings: 30 }) });
  }
  return { hero: popular.slice(0, 5), rails };
}
