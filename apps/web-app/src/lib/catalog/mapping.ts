/**
 * Deterministic MovieLens -> database identity mapping (ADR-035). Pure and dependency-free so the rule can be tested exhaustively.
 *
 * It MUST stay identical to `machine-learning/enrichment/catalogue_import.py`: a film is persistable only when it has a TMDB id
 * and no other MovieLens film claims the same id. Nothing is ever invented, guessed or merged.
 */
export type SyncStatus = "linked" | "no_tmdb_link" | "ambiguous_tmdb_link";

export interface MappingInput {
  id: number;
  title: string;
  tmdbId: number | null;
}

export interface MappingEntry {
  id: number;
  title: string;
  status: SyncStatus;
  /** Number of MovieLens films that claim this film's TMDB id (0 when it has none). */
  claims: number;
}

export interface MappingReport {
  total: number;
  linked: number;
  unmapped: number;
  noTmdbLink: number;
  ambiguousTmdbLink: number;
  entries: MappingEntry[];
  unmappedEntries: MappingEntry[];
}

/** Valid TMDB ids are positive safe integers; anything else counts as "no link" (never coerced). */
function validTmdb(v: number | null | undefined): v is number {
  return typeof v === "number" && Number.isSafeInteger(v) && v > 0;
}

export function computeMapping(movies: readonly MappingInput[]): MappingReport {
  const claims = new Map<number, number>();
  for (const m of movies) if (validTmdb(m.tmdbId)) claims.set(m.tmdbId, (claims.get(m.tmdbId) ?? 0) + 1);
  const entries: MappingEntry[] = movies.map((m) => {
    if (!validTmdb(m.tmdbId)) return { id: m.id, title: m.title, status: "no_tmdb_link", claims: 0 };
    const n = claims.get(m.tmdbId) ?? 0;
    return { id: m.id, title: m.title, status: n > 1 ? "ambiguous_tmdb_link" : "linked", claims: n };
  });
  const unmappedEntries = entries.filter((e) => e.status !== "linked").sort((a, b) => a.id - b.id);
  return {
    total: entries.length,
    linked: entries.length - unmappedEntries.length,
    unmapped: unmappedEntries.length,
    noTmdbLink: unmappedEntries.filter((e) => e.status === "no_tmdb_link").length,
    ambiguousTmdbLink: unmappedEntries.filter((e) => e.status === "ambiguous_tmdb_link").length,
    entries,
    unmappedEntries,
  };
}

export const NOT_SAVEABLE_MESSAGE = "This title can't be saved to your lists, ratings or history yet. You can still browse it.";
