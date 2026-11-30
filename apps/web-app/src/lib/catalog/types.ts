/** Movie as exposed by the catalogue adapter. `posterPath` is a TMDB path when TMDB-backed, else null. */
export interface Movie {
  id: number;
  tmdbId: number | null;
  title: string;
  year: number | null;
  genres: string[];
  avgRating: number | null;
  ratingCount: number;
  /** MovieLens links.csv external identifier, when genuinely present. */
  imdbId?: number | null;
  /** Count for each half-star bucket: 0.5, 1.0, ... 5.0 (MovieLens). */
  ratingHistogram?: number[];
  /** Unedited MovieLens member tags, filtered/aggregated by the offline exporter. */
  communityTags?: string[];
  posterPath: string | null;
  altPosterPath: string | null;
  backdropPath: string | null;
  overview: string | null;
  /** Same-origin artwork URLs served by /api/artwork (Trakt via the InsForge gateway). Absent when the gateway is not configured. */
  artwork?: { poster: string; backdrop: string };
  /** Where the record comes from; the UI labels non-TMDB data. */
  source: "movielens-dev" | "tmdb";
  /** Whether the title has a stable database identity (ADR-035). Absent means "assume linked" (e.g. fixtures). */
  syncStatus?: "linked" | "no_tmdb_link" | "ambiguous_tmdb_link";
}

export interface SearchFilters {
  q?: string;
  genres?: string[];
  yearFrom?: number;
  yearTo?: number;
  minRating?: number;
  /** Minimum number of ratings (vote count) so tiny samples do not dominate rankings. */
  minVotes?: number;
  sort?: "relevance" | "rating" | "popularity" | "year";
  limit?: number;
  offset?: number;
}

export interface Page<T> {
  items: T[];
  total: number;
  nextOffset: number | null;
}

export interface CatalogueAdapter {
  readonly mode: "dev-fixture" | "insforge";
  size(): number;
  get(id: number): Movie | null;
  search(f: SearchFilters): Page<Movie>;
  suggest(q: string, limit?: number): Movie[];
  similar(id: number, limit?: number): { movie: Movie; score: number }[];
  popular(limit: number, opts?: { genre?: string; minYear?: number; maxYear?: number; minRatings?: number }): Movie[];
  genres(): string[];
}
