/** Recent films recorded in Wikidata (CC0 facts).
 * Separate from the MovieLens personal recommendation engine.
 */
export interface FreeImage {
  url: string;
  descriptionUrl: string;
  license: string;
  licenseUrl: string;
  author: string | null;
  width: number;
  height: number;
}
export interface RecentFilm {
  id: string; // Wikidata Q ID, NOT a MovieLens movie ID.
  title: string;
  releaseDate: string;
  sourceUrl: string;
  /** Set to "month" when Wikidata only records the month; absent means a day-precision date. */
  datePrecision?: "month";
  image?: FreeImage;
}
/** Minimal shape of a Wikidata P577 (publication date) statement from wbgetentities. */
export interface ReleaseClaim {
  mainsnak?: { datavalue?: { value?: { time?: string; precision?: number } } };
}
const TIME = /^\+?(\d{4})-(\d{2})-(\d{2})T/;
/** Earliest recorded release year across every P577 statement, or null when none is readable. */
export function earliestClaimYear(claims: ReleaseClaim[]): number | null {
  const years = claims.map((c) => {
    const m = TIME.exec(c.mainsnak?.datavalue?.value?.time ?? "");
    return m ? Number(m[1]) : NaN;
  }).filter(Number.isFinite);
  return years.length ? Math.min(...years) : null;
}
/**
 * Confirms that `date` (YYYY-MM-DD, taken from a SPARQL value that has lost its precision) is
 * really recorded by Wikidata, and says how precisely. Month-only statements are stored as
 * `YYYY-MM-00` with precision 10; SPARQL shows them as the 1st, which would be false precision.
 * Returns null when no statement supports the date (it is then not shown as a release).
 */
export function classifyReleaseDate(date: string, claims: ReleaseClaim[]): "day" | "month" | null {
  let month = false;
  for (const claim of claims) {
    const value = claim.mainsnak?.datavalue?.value;
    const m = TIME.exec(value?.time ?? "");
    if (!m || typeof value?.precision !== "number") continue;
    if (value.precision >= 11 && `${m[1]}-${m[2]}-${m[3]}` === date) return "day";
    if (value.precision === 10 && `${m[1]}-${m[2]}` === date.slice(0, 7)) month = true;
  }
  return month ? "month" : null;
}
/**
 * Keeps only films whose earliest recorded release is this or last calendar year (so a vintage
 * film with a recent re-release date is not advertised as new) and whose displayed date is
 * supported by a statement. Pure: callers supply the wbgetentities `entities` map.
 */
export function applyReleaseVerification<T extends RecentFilm>(
  films: T[],
  entities: Record<string, { claims?: { P577?: ReleaseClaim[] } }>,
  now: Date,
): T[] {
  const earliestAllowed = now.getUTCFullYear() - 1;
  const out: T[] = [];
  for (const film of films) {
    const claims = entities[film.id]?.claims?.P577 ?? [];
    const first = earliestClaimYear(claims);
    if (first === null || first < earliestAllowed) continue;
    const precision = classifyReleaseDate(film.releaseDate, claims);
    if (!precision) continue;
    out.push(precision === "month" ? { ...film, datePrecision: "month" } : film);
  }
  return out;
}
/** "25 Nov 2026", or "Nov 2026" when Wikidata only lists the month. */
export function formatReleaseDate(film: Pick<RecentFilm, "releaseDate" | "datePrecision">, long = false): string {
  const when = new Date(film.releaseDate + "T12:00:00Z");
  const month = long ? "long" : "short";
  return film.datePrecision === "month"
    ? when.toLocaleDateString("en-IN", { month, year: "numeric", timeZone: "UTC" })
    : when.toLocaleDateString("en-IN", { day: "numeric", month, year: "numeric", timeZone: "UTC" });
}
export type SparqlBinding = { value?: string };
export type SparqlRow = {
  film?: SparqlBinding;
  label?: SparqlBinding;
  date?: SparqlBinding;
  links?: SparqlBinding;
  image?: SparqlBinding;
};
/** Deterministic parsing; never guesses movie identity, ratings, plot or poster. */
export function parseRecentFilms(rows: SparqlRow[], now = new Date()): Array<RecentFilm & { imageFile?: string }> {
  const seen = new Set<string>();
  const films: Array<RecentFilm & { imageFile?: string }> = [];
  for (const row of rows) {
    const match = /^https?:\/\/www\.wikidata\.org\/entity\/(Q[1-9][0-9]*)$/.exec(row.film?.value ?? "");
    const title = row.label?.value?.trim();
    const rawDate = row.date?.value;
    if (!match || !title || title.length > 150 || !rawDate) continue;
    const dt = new Date(rawDate);
    if (!Number.isFinite(dt.getTime()) || dt.getTime() > now.getTime() + 86400000) continue;
    const date = dt.toISOString().slice(0, 10);
    const id = match[1];
    if (seen.has(id)) continue; // region-specific releases must not duplicate film cards
    seen.add(id);
    let imageFile: string | undefined;
    try {
      const u = new URL(row.image?.value ?? "");
      if (u.hostname === "commons.wikimedia.org" && u.pathname.includes("/Special:FilePath/")) {
        const file = decodeURIComponent(u.pathname.split("/").pop() ?? "");
        if (file && file.length <= 180 && !/[\\/?#]/.test(file)) imageFile = file;
      }
    } catch { /* no image: original CineMatch artwork remains the fallback */ }
    films.push({ id, title, releaseDate: date, sourceUrl: "https://www.wikidata.org/wiki/" + id, ...(imageFile ? { imageFile } : {}) });
  }
  return films;
}
