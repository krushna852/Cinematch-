import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import type { Movie } from "@/lib/catalog/types";
import { artworkDir } from "./artwork";
import { gatewayJson, traktConfigured } from "./gateway";

export interface TraktMovie {
  traktId: number | null;
  imdbId: string | null;
  tmdbId: number | null;
  slug: string | null;
  title: string | null;
  year: number | null;
  tagline: string | null;
  overview: string | null;
  released: string | null;
  runtime: number | null;
  certification: string | null;
  genres: string[];
  rating: number | null;
  votes: number | null;
  trailer: string | null;
  images: { poster: string | null; backdrop: string | null; banner: string | null; thumb: string | null };
}
export interface TraktRatings {
  rating: number | null;
  votes: number | null;
  distribution: Record<string, number> | null;
}
export interface TraktDetail {
  movie: TraktMovie;
  ratings: TraktRatings | null;
}
export type TraktTrending = TraktMovie & { watchers: number };

export const imdbCode = (n: number | null | undefined): string | undefined =>
  typeof n === "number" && Number.isSafeInteger(n) && n > 0 ? `tt${String(n).padStart(7, "0")}` : undefined;

/** Gateway parameters that identify a catalogue film: external ids first, verified by title + year. */
export function lookupParams(m: Pick<Movie, "imdbId" | "tmdbId" | "title" | "year">) {
  return { imdb: imdbCode(m.imdbId), tmdb: m.tmdbId ?? undefined, title: m.title, year: m.year ?? undefined };
}

/** Relative same-origin artwork URLs the UI may request. Absent when the gateway is not configured. */
export function artworkFor(m: { id: number }) {
  return traktConfigured() ? { poster: `/api/artwork/${m.id}/poster`, backdrop: `/api/artwork/${m.id}/backdrop` } : undefined;
}

// ---- small JSON cache (memory + disk) so details/trending survive restarts and spare the Trakt rate limit ----
const mem = new Map<string, { at: number; value: unknown }>();

async function cached<T>(name: string, ttlMs: number, load: () => Promise<T | null>): Promise<T | null> {
  const hit = mem.get(name);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;
  const file = path.join(path.dirname(artworkDir()), "trakt", `${name}.json`);
  try {
    const st = await fs.stat(file);
    if (Date.now() - st.mtimeMs < ttlMs) {
      const value = JSON.parse(await fs.readFile(file, "utf-8")) as T;
      mem.set(name, { at: st.mtimeMs, value });
      return value;
    }
  } catch {
    /* no fresh disk copy */
  }
  const fresh = await load();
  if (fresh) {
    mem.set(name, { at: Date.now(), value: fresh });
    try {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, JSON.stringify(fresh));
    } catch {
      /* cache write is best-effort */
    }
    return fresh;
  }
  // Stale-if-error: an expired disk copy is better than nothing when the cloud is down.
  try {
    return JSON.parse(await fs.readFile(file, "utf-8")) as T;
  } catch {
    return null;
  }
}

const DAY = 24 * 60 * 60 * 1000;

export async function getTraktDetail(movie: Movie): Promise<TraktDetail | null> {
  if (!traktConfigured()) return null;
  return cached<TraktDetail>(`detail-m${movie.id}`, DAY, async () => {
    const r = await gatewayJson<TraktDetail>({ action: "detail", ...lookupParams(movie) });
    return r.ok ? r.data : null;
  });
}

export async function getTraktTrending(limit = 20): Promise<TraktTrending[]> {
  if (!traktConfigured()) return [];
  const r = await cached<{ items: TraktTrending[] }>(`trending-${limit}`, 15 * 60 * 1000, async () => {
    const g = await gatewayJson<{ items: TraktTrending[] }>({ action: "trending", limit });
    return g.ok ? g.data : null;
  });
  return r?.items ?? [];
}

export async function searchTrakt(q: string, limit = 10): Promise<TraktMovie[]> {
  if (!traktConfigured()) return [];
  const g = await gatewayJson<{ items: TraktMovie[] }>({ action: "search", q, limit });
  return g.ok ? g.data.items : [];
}
