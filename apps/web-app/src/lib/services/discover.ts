import type { SearchFilters } from "@/lib/catalog/types";

export interface PoolDef {
  slug: string;
  title: string;
  blurb: string;
  filters: SearchFilters;
}

/** Pools computable from the MovieLens development data. Each is a transparent, reproducible query. */
export const POOLS: PoolDef[] = [
  { slug: "popular", title: "Popular", blurb: "Weighted rating x log(votes) across the whole catalogue.", filters: { sort: "popularity", minVotes: 20 } },
  { slug: "top-rated", title: "Highest rated", blurb: "Best average rating among titles with at least 50 ratings.", filters: { sort: "rating", minVotes: 50 } },
  { slug: "recent", title: "Recent releases", blurb: "Newest titles in the dataset (the data ends in 2018) with at least 10 ratings.", filters: { sort: "year", minVotes: 10 } },
  { slug: "classics", title: "Classics", blurb: "Popular titles released before 1980.", filters: { sort: "popularity", yearTo: 1979, minVotes: 20 } },
  { slug: "modern", title: "Modern favourites", blurb: "Popular titles released from 2010 onwards.", filters: { sort: "popularity", yearFrom: 2010, minVotes: 20 } },
];

/** Needs data we do not have yet. The UI says so instead of showing invented lists. */
export const UNAVAILABLE_POOLS: { slug: string; title: string; needs: string }[] = [
  { slug: "trending", title: "Trending", needs: "TMDB daily/weekly trending data, or enough real CineMatch click traffic." },
  { slug: "now-playing", title: "Now playing", needs: "TMDB now-playing data per region (needs a TMDB token and enrichment)." },
  { slug: "upcoming", title: "Upcoming", needs: "TMDB upcoming release dates per region (needs a TMDB token and enrichment)." },
  { slug: "regional", title: "India & regional", needs: "Language metadata from TMDB; MovieLens has no original-language field, so regional discovery cannot be honest without it." },
];

export const poolBySlug = (slug: string) => POOLS.find((p) => p.slug === slug);
export const unavailableBySlug = (slug: string) => UNAVAILABLE_POOLS.find((p) => p.slug === slug);
