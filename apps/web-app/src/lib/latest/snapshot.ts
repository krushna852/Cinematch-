import "server-only";
import initial from "./initial.json";
import type { RecentFilm } from "./types";

export function getFreshRecentSnapshot(): { items: RecentFilm[]; updatedAt: string } | null {
  const recorded = Date.parse(initial.updatedAt);
  if (!Number.isFinite(recorded) || recorded > Date.now() + 60_000) return null;
  // Static data is clearly time-bounded. When stale, wait for the live free
  // Wikidata feed rather than mislabel old material as current.
  if (Date.now() - recorded > 48 * 60 * 60 * 1000 || initial.items.length < 2) return null;
  return { items: initial.items, updatedAt: initial.updatedAt };
}
