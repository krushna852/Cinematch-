import type { Movie } from "@/lib/catalog/types";

/**
 * Rule-based curation (moods and collections). These are transparent filters over MovieLens genres, years and
 * rating statistics, NOT machine-learning output and NOT editorial picks. The UI states this on every page.
 */
export interface CuratedDef {
  kind: "mood" | "collection";
  slug: string;
  title: string;
  blurb: string;
  /** Movie must have at least one of these genres. */
  genresAny?: string[];
  /** Movie must have all of these genres. */
  genresAll?: string[];
  /** Movie must have none of these genres. */
  genresNone?: string[];
  yearFrom?: number;
  yearTo?: number;
  minVotes: number;
  maxVotes?: number;
  minRating?: number;
  sort: "popularity" | "rating";
}

export const MOODS: CuratedDef[] = [
  { kind: "mood", slug: "cozy", title: "Cozy and light", blurb: "Comedy, animation, children's and romance titles, without horror, thrillers or war.", genresAny: ["Comedy", "Animation", "Children", "Romance"], genresNone: ["Horror", "Thriller", "War", "Crime"], minVotes: 30, minRating: 3.5, sort: "popularity" },
  { kind: "mood", slug: "tense", title: "Edge of your seat", blurb: "Thriller, crime, mystery and horror titles rated 3.6 or higher.", genresAny: ["Thriller", "Crime", "Mystery", "Horror"], minVotes: 30, minRating: 3.6, sort: "popularity" },
  { kind: "mood", slug: "mind-bending", title: "Mind-bending", blurb: "Sci-fi, mystery and fantasy titles with strong ratings.", genresAny: ["Sci-Fi", "Mystery", "Fantasy"], minVotes: 40, minRating: 3.8, sort: "rating" },
  { kind: "mood", slug: "adrenaline", title: "Adrenaline", blurb: "Action and adventure favourites.", genresAny: ["Action", "Adventure"], genresNone: ["Documentary"], minVotes: 40, minRating: 3.5, sort: "popularity" },
  { kind: "mood", slug: "emotional", title: "A good cry", blurb: "Highly rated drama and romance.", genresAny: ["Drama", "Romance"], genresNone: ["Comedy"], minVotes: 50, minRating: 3.9, sort: "rating" },
  { kind: "mood", slug: "family", title: "Family night", blurb: "Animation and children's titles, without horror.", genresAny: ["Animation", "Children"], genresNone: ["Horror", "Crime"], minVotes: 25, minRating: 3.4, sort: "popularity" },
];

export const COLLECTIONS: CuratedDef[] = [
  { kind: "collection", slug: "hidden-gems", title: "Hidden gems", blurb: "Rated 4.0 or higher but with only 15 to 49 ratings, so easy to miss.", minVotes: 15, maxVotes: 49, minRating: 4.0, sort: "rating" },
  { kind: "collection", slug: "nineties", title: "The 1990s", blurb: "Popular titles released from 1990 to 1999.", yearFrom: 1990, yearTo: 1999, minVotes: 30, sort: "popularity" },
  { kind: "collection", slug: "crime-sagas", title: "Crime stories", blurb: "Crime and drama together, rated 3.9 or higher.", genresAll: ["Crime", "Drama"], minVotes: 40, minRating: 3.9, sort: "rating" },
  { kind: "collection", slug: "romcoms", title: "Romantic comedies", blurb: "Titles tagged both romance and comedy.", genresAll: ["Romance", "Comedy"], minVotes: 30, sort: "popularity" },
  { kind: "collection", slug: "documentaries", title: "Documentaries", blurb: "Documentary titles with at least 10 ratings.", genresAll: ["Documentary"], minVotes: 10, sort: "rating" },
  { kind: "collection", slug: "animation-classics", title: "Animation through the decades", blurb: "Animated titles released before 2000.", genresAll: ["Animation"], yearTo: 1999, minVotes: 25, sort: "popularity" },
];

export const curatedBySlug = (kind: CuratedDef["kind"], slug: string) => (kind === "mood" ? MOODS : COLLECTIONS).find((c) => c.slug === slug);

export function matches(def: CuratedDef, m: Movie): boolean {
  if (m.ratingCount < def.minVotes) return false;
  if (def.maxVotes != null && m.ratingCount > def.maxVotes) return false;
  if (def.minRating != null && (m.avgRating ?? 0) < def.minRating) return false;
  if (def.yearFrom != null && (m.year ?? 0) < def.yearFrom) return false;
  if (def.yearTo != null && (m.year ?? 9999) > def.yearTo) return false;
  if (def.genresAny && !def.genresAny.some((g) => m.genres.includes(g))) return false;
  if (def.genresAll && !def.genresAll.every((g) => m.genres.includes(g))) return false;
  if (def.genresNone?.some((g) => m.genres.includes(g))) return false;
  return true;
}

/** `popHat` is parallel to `movies` (see dev-catalog). Ties break on id so output is deterministic. */
export function curate(def: CuratedDef, movies: Movie[], popHat: ArrayLike<number>): Movie[] {
  const scored = movies.flatMap((m, i) => (matches(def, m) ? [{ m, pop: popHat[i] }] : []));
  scored.sort((a, b) =>
    def.sort === "rating" ? (b.m.avgRating ?? 0) - (a.m.avgRating ?? 0) || b.m.ratingCount - a.m.ratingCount || a.m.id - b.m.id : b.pop - a.pop || a.m.id - b.m.id,
  );
  return scored.map((s) => s.m);
}

/** Surprise Me candidates: well-rated with enough ratings, not hidden or watched by the subject. */
export function surpriseCandidates(movies: Movie[], exclude: ReadonlySet<number>): Movie[] {
  return movies.filter((m) => m.ratingCount >= 30 && (m.avgRating ?? 0) >= 3.7 && !exclude.has(m.id));
}

export function pickSurprise(candidates: Movie[], random: () => number = Math.random): Movie | null {
  if (!candidates.length) return null;
  return candidates[Math.min(candidates.length - 1, Math.floor(random() * candidates.length))];
}
