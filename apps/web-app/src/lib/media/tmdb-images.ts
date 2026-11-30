/**
 * TMDB image URL builder restricted to the sizes TMDB guarantees (Research Pack finding 13).
 * Posters: w92 w154 w185 w342 w500 w780 original. Backdrops: w300 w780 w1280 original.
 */
export const POSTER_SIZES = [92, 154, 185, 342, 500, 780] as const;
export const BACKDROP_SIZES = [300, 780, 1280] as const;
export const TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p";

const PATH_RE = /^\/[A-Za-z0-9_-]{8,64}\.(jpg|jpeg|png|webp)$/;

export type ImageKind = "poster" | "backdrop";

export function isValidTmdbPath(path: string | null | undefined): path is string {
  return typeof path === "string" && PATH_RE.test(path);
}

/** Smallest guaranteed size that is >= the requested CSS width (capped at the largest size). */
export function pickSize(kind: ImageKind, width: number): number {
  const sizes = kind === "poster" ? POSTER_SIZES : BACKDROP_SIZES;
  return sizes.find((s) => s >= width) ?? sizes[sizes.length - 1];
}

export function tmdbImageUrl(path: string | null | undefined, kind: ImageKind, width: number): string | null {
  if (!isValidTmdbPath(path)) return null;
  return `${TMDB_IMAGE_BASE}/w${pickSize(kind, width)}${path}`;
}

export function tmdbSrcSet(path: string | null | undefined, kind: ImageKind): string | undefined {
  if (!isValidTmdbPath(path)) return undefined;
  const sizes = kind === "poster" ? POSTER_SIZES : BACKDROP_SIZES;
  return sizes.map((s) => `${TMDB_IMAGE_BASE}/w${s}${path} ${s}w`).join(", ");
}

export interface PosterSource {
  title: string;
  posterPath: string | null;
  altPosterPath: string | null;
  backdropPath: string | null;
  /** Same-origin cached artwork (/api/artwork/...). Tried first; failure falls through to the rest of the chain. */
  artwork?: { poster?: string | null; backdrop?: string | null };
}

const ARTWORK_RE = /^\/api\/artwork\/(?:trakt\/)?\d{1,9}\/(?:poster|backdrop)$/;
export function isArtworkUrl(u: string | null | undefined): u is string {
  return typeof u === "string" && ARTWORK_RE.test(u);
}

export interface PosterCandidate {
  kind: "artwork" | "primary" | "alternative" | "backdrop";
  src: string;
  srcSet?: string;
}

/**
 * Ordered fallback chain (Research Pack 5.5): primary poster -> alternative poster -> backdrop-based visual
 * -> (caller renders) locally generated branded SVG. Invalid or missing paths are skipped, never rendered.
 */
export function posterChain(movie: PosterSource, width: number): PosterCandidate[] {
  const out: PosterCandidate[] = [];
  if (isArtworkUrl(movie.artwork?.poster)) out.push({ kind: "artwork", src: movie.artwork.poster });
  const p = tmdbImageUrl(movie.posterPath, "poster", width);
  if (p) out.push({ kind: "primary", src: p, srcSet: tmdbSrcSet(movie.posterPath, "poster") });
  const a = movie.altPosterPath && movie.altPosterPath !== movie.posterPath ? tmdbImageUrl(movie.altPosterPath, "poster", width) : null;
  if (a) out.push({ kind: "alternative", src: a, srcSet: tmdbSrcSet(movie.altPosterPath, "poster") });
  const b = tmdbImageUrl(movie.backdropPath, "backdrop", width * 2);
  if (b) out.push({ kind: "backdrop", src: b });
  return out;
}

/** Deterministic hue (0-359) from a title so the same film always gets the same branded poster. */
export function titleHue(title: string): number {
  let h = 2166136261;
  for (let i = 0; i < title.length; i++) {
    h ^= title.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 360;
}
