/**
 * CineMatch AI - Trakt gateway (InsForge edge function, Deno).
 *
 * Server-to-server only: the Next.js app calls this with the `x-cinematch-token` header. The Trakt client id
 * (secret TRAKT_CLIENT_ID) and the gateway token (secret CINEMATCH_GATEWAY_TOKEN) never leave InsForge / the app server.
 *
 *   GET ?action=trending&limit=20
 *   GET ?action=search&q=inception&limit=10
 *   GET ?action=detail&imdb=tt1375666 | tmdb=27205 | trakt=16662 | title=..&year=..   (movie + ratings + image paths;
 *       optional title+year verify the match, and match by title+year alone when no external id exists)
 *   GET ?action=ratings&imdb=... | tmdb=... | trakt=...
 *   GET ?action=image&imdb=...|tmdb=...|trakt=...&kind=poster|backdrop|banner|thumb   (binary image bytes)
 *   GET ?action=health
 *
 * Images are fetched server-side from Trakt's CDN (host allow-listed) and returned as bytes so the app can cache them;
 * the browser never hotlinks the CDN. Errors are structured JSON: { error, message, retryAfter? }.
 */
const TRAKT = "https://api.trakt.tv";
const IMAGE_HOST = "media.trakt.tv";
const TIMEOUT_MS = 8000;
const MAX_IMAGE_BYTES = 3_000_000;
const TTL_MS = 10 * 60 * 1000;
const cache = new Map<string, { at: number; value: unknown }>();

const KIND_TO_FIELD: Record<string, string> = { poster: "poster", backdrop: "fanart", banner: "banner", thumb: "thumb" };

class HttpError extends Error {
  constructor(public status: number, public code: string, message: string, public retryAfter?: number) {
    super(message);
  }
}

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...extra } });
}

function clampInt(v: string | null, def: number, min: number, max: number): number {
  const n = Number.parseInt(v ?? "", 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
}

/** Constant-time string compare so the token check does not leak length/prefix timing. */
function safeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

async function trakt(path: string): Promise<unknown> {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const key = Deno.env.get("TRAKT_CLIENT_ID");
  if (!key) throw new HttpError(503, "not_configured", "Trakt is not configured on this backend.");
  let res: Response;
  try {
    res = await fetch(TRAKT + path, {
      headers: { "trakt-api-key": key, "trakt-api-version": "2", "Content-Type": "application/json", "User-Agent": "CineMatchAI/1.0" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: "error",
    });
  } catch {
    throw new HttpError(504, "upstream_timeout", "Trakt did not respond in time.");
  }
  if (res.status === 404) throw new HttpError(404, "not_found", "Movie not found on Trakt.");
  if (res.status === 429) throw new HttpError(429, "rate_limited", "Trakt rate limit reached.", Number(res.headers.get("retry-after")) || 30);
  if (res.status === 401 || res.status === 403) throw new HttpError(502, "upstream_auth", "Trakt rejected the API key.");
  if (!res.ok) throw new HttpError(502, "upstream_error", `Trakt returned HTTP ${res.status}.`);
  let value: unknown;
  try {
    value = await res.json();
  } catch {
    throw new HttpError(502, "upstream_invalid", "Trakt returned an invalid response.");
  }
  if (cache.size > 500) cache.clear();
  cache.set(path, { at: Date.now(), value });
  return value;
}

type Ids = { imdb?: string; tmdb?: string; trakt?: string };

type Hint = { title?: string; year?: number };

function readIds(p: URLSearchParams): Ids & Hint {
  const imdb = p.get("imdb");
  const tmdb = p.get("tmdb");
  const tr = p.get("trakt");
  const title = (p.get("title") ?? "").trim().slice(0, 150) || undefined;
  const yearRaw = p.get("year");
  const year = yearRaw && /^\d{4}$/.test(yearRaw) ? Number(yearRaw) : undefined;
  if (imdb && !/^tt\d{5,10}$/.test(imdb)) throw new HttpError(400, "bad_request", "Invalid imdb id.");
  if (tmdb && !/^\d{1,9}$/.test(tmdb)) throw new HttpError(400, "bad_request", "Invalid tmdb id.");
  if (tr && !/^\d{1,9}$/.test(tr)) throw new HttpError(400, "bad_request", "Invalid trakt id.");
  if (!imdb && !tmdb && !tr && !(title && year)) throw new HttpError(400, "bad_request", "Provide imdb, tmdb, trakt, or title with year.");
  return { imdb: imdb ?? undefined, tmdb: tmdb ?? undefined, trakt: tr ?? undefined, title, year };
}

/** "Matrix, The" -> "the matrix"; drops "(a.k.a. ...)" and punctuation so MovieLens and Trakt titles compare equal. */
function normTitle(t: string): string {
  let x = t.replace(/\(a\.k\.a\.[^)]*\)/gi, "").replace(/\(\d{4}\)\s*$/, "").trim();
  const m = x.match(/^(.*),\s*(The|A|An)$/i);
  if (m) x = `${m[2]} ${m[1]}`;
  return x.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/&/g, "and").replace(/[^a-z0-9]+/g, " ").trim();
}

/** A match found through external ids is accepted unless the release year is clearly different (> 1 year). */
function yearAgrees(movie: any, year?: number): boolean {
  return !year || !movie?.year || Math.abs(Number(movie.year) - year) <= 1;
}

/**
 * Resolve a MovieLens title to a Trakt movie. Order: trakt id, imdb id, tmdb id (each verified against the supplied year),
 * then a title + year search accepted only on an exact normalised-title match with the same year. Never guesses.
 */
async function resolveMovie(h: Ids & Hint): Promise<any> {
  const tryIds = async (): Promise<any | null> => {
    try {
      if (h.trakt) return await trakt(`/movies/${h.trakt}?extended=full,images`);
      if (h.imdb) {
        try {
          return await trakt(`/movies/${h.imdb}?extended=full,images`);
        } catch (e) {
          if (!(e instanceof HttpError && e.status === 404) || !h.tmdb) throw e;
        }
      }
      if (h.tmdb) {
        const r = (await trakt(`/search/tmdb/${h.tmdb}?type=movie&extended=full,images`)) as any[];
        return (Array.isArray(r) ? r.find((x) => x?.type === "movie")?.movie : null) ?? null;
      }
    } catch (e) {
      if (e instanceof HttpError && e.status === 404) return null;
      throw e;
    }
    return null;
  };
  const byIds = await tryIds();
  if (byIds && yearAgrees(byIds, h.year)) return byIds;
  if (h.title && h.year) {
    const want = normTitle(h.title);
    const r = (await trakt(`/search/movie?query=${encodeURIComponent(h.title.replace(/\s*\(\d{4}\)\s*$/, ""))}&years=${h.year}&limit=8&extended=full,images`)) as any[];
    const hit = (Array.isArray(r) ? r : []).map((x) => x?.movie).find((m) => m && normTitle(String(m.title ?? "")) === want && Number(m.year) === h.year);
    if (hit) return hit;
  }
  throw new HttpError(404, "not_found", "Movie not found on Trakt.");
}

function imagePath(movie: any, field: string): string | null {
  const first = movie?.images?.[field]?.[0];
  if (typeof first !== "string") return null;
  const clean = first.replace(/^https?:\/\//, "");
  return clean.startsWith(IMAGE_HOST + "/") ? clean : null;
}

function normalise(movie: any) {
  return {
    traktId: movie?.ids?.trakt ?? null,
    imdbId: movie?.ids?.imdb ?? null,
    tmdbId: movie?.ids?.tmdb ?? null,
    slug: movie?.ids?.slug ?? null,
    title: movie?.title ?? null,
    year: movie?.year ?? null,
    tagline: movie?.tagline ?? null,
    overview: movie?.overview ?? null,
    released: movie?.released ?? null,
    runtime: movie?.runtime ?? null,
    certification: movie?.certification ?? null,
    genres: Array.isArray(movie?.genres) ? movie.genres : [],
    rating: typeof movie?.rating === "number" ? movie.rating : null,
    votes: typeof movie?.votes === "number" ? movie.votes : null,
    trailer: typeof movie?.trailer === "string" && /^https:\/\/(www\.)?youtube\.com\//.test(movie.trailer) ? movie.trailer : null,
    images: { poster: imagePath(movie, "poster"), backdrop: imagePath(movie, "fanart"), banner: imagePath(movie, "banner"), thumb: imagePath(movie, "thumb") },
  };
}

async function fetchImage(path: string): Promise<Response> {
  const url = new URL("https://" + path);
  if (url.hostname !== IMAGE_HOST || !/^\/movies\/\d+\/[a-z]+\/[a-z]+\.(webp|jpg|png)$/.test(url.pathname)) throw new HttpError(400, "bad_request", "Image path rejected.");
  let res: Response;
  try {
    res = await fetch(url, { headers: { "User-Agent": "CineMatchAI/1.0" }, signal: AbortSignal.timeout(TIMEOUT_MS), redirect: "error" });
  } catch {
    throw new HttpError(504, "upstream_timeout", "Image host did not respond in time.");
  }
  if (res.status === 404) throw new HttpError(404, "no_image", "Image not available.");
  if (!res.ok) throw new HttpError(502, "upstream_error", `Image host returned HTTP ${res.status}.`);
  const type = res.headers.get("content-type") ?? "";
  if (!/^image\/(webp|jpeg|png)$/.test(type)) throw new HttpError(502, "upstream_invalid", "Unexpected image content type.");
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) throw new HttpError(502, "upstream_invalid", "Image size out of range.");
  return new Response(bytes, { status: 200, headers: { "Content-Type": type, "Cache-Control": "public, max-age=86400", "X-Content-Type-Options": "nosniff" } });
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== "GET") return json({ error: "method_not_allowed", message: "GET only." }, 405);
  const expected = Deno.env.get("CINEMATCH_GATEWAY_TOKEN") ?? "";
  const given = req.headers.get("x-cinematch-token") ?? "";
  if (!expected || !safeEqual(given, expected)) return json({ error: "unauthorized", message: "Missing or invalid gateway token." }, 401);

  const p = new URL(req.url).searchParams;
  try {
    switch (p.get("action")) {
      case "health":
        return json({ ok: true, trakt: Boolean(Deno.env.get("TRAKT_CLIENT_ID")) });
      case "trending": {
        const limit = clampInt(p.get("limit"), 20, 1, 40);
        const r = (await trakt(`/movies/trending?limit=${limit}&extended=full,images`)) as any[];
        const items = (Array.isArray(r) ? r : []).filter((x) => x?.movie).map((x) => ({ watchers: x.watchers ?? 0, ...normalise(x.movie) }));
        return json({ items });
      }
      case "search": {
        const q = (p.get("q") ?? "").trim();
        if (q.length < 2 || q.length > 100) throw new HttpError(400, "bad_request", "q must be 2-100 characters.");
        const limit = clampInt(p.get("limit"), 10, 1, 20);
        const r = (await trakt(`/search/movie?query=${encodeURIComponent(q)}&limit=${limit}&extended=full,images`)) as any[];
        const items = (Array.isArray(r) ? r : []).filter((x) => x?.movie).map((x) => normalise(x.movie));
        return json({ items });
      }
      case "detail": {
        const movie = await resolveMovie(readIds(p));
        const ids = normalise(movie);
        let ratings: unknown = null;
        try {
          const r = (await trakt(`/movies/${ids.traktId}/ratings`)) as any;
          ratings = { rating: r?.rating ?? null, votes: r?.votes ?? null, distribution: r?.distribution ?? null };
        } catch (e) {
          if (!(e instanceof HttpError)) throw e; // ratings are optional; detail still returns
        }
        return json({ movie: ids, ratings });
      }
      case "ratings": {
        const movie = normalise(await resolveMovie(readIds(p)));
        const r = (await trakt(`/movies/${movie.traktId}/ratings`)) as any;
        return json({ traktId: movie.traktId, rating: r?.rating ?? null, votes: r?.votes ?? null, distribution: r?.distribution ?? null });
      }
      case "image": {
        const kind = p.get("kind") ?? "poster";
        const field = KIND_TO_FIELD[kind];
        if (!field) throw new HttpError(400, "bad_request", "Invalid image kind.");
        const movie = await resolveMovie(readIds(p));
        const path = imagePath(movie, field);
        if (!path) throw new HttpError(404, "no_image", `No ${kind} image on Trakt for this movie.`);
        return await fetchImage(path);
      }
      default:
        throw new HttpError(400, "bad_request", "Unknown action.");
    }
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.code, message: e.message, ...(e.retryAfter ? { retryAfter: e.retryAfter } : {}) }, e.status, e.retryAfter ? { "Retry-After": String(e.retryAfter) } : {});
    console.error("trakt-movies unexpected error", e instanceof Error ? e.message : "unknown");
    return json({ error: "internal", message: "Unexpected error." }, 500);
  }
}
