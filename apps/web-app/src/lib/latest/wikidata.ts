import "server-only";
import { applyReleaseVerification, parseRecentFilms, type FreeImage, type RecentFilm, type ReleaseClaim, type SparqlRow } from "./types";
import { getFreshRecentSnapshot } from "./snapshot";
import { freeImageFromInfo, type CommonsImageInfo } from "./commons";

type Feed = { items: RecentFilm[]; updatedAt: string; status: "available" | "unavailable"; source: "Wikidata"; };
const EMPTY: Feed = { items: [], updatedAt: "", status: "unavailable", source: "Wikidata" };
let cached: { until: number; value: Feed } | undefined;
let pending: Promise<Feed> | undefined;
const UA = "CineMatchAI/0.1 (educational read-only Wikimedia metadata client)";
const DAY = 24 * 60 * 60 * 1000;

function recentQuery(today: Date): string {
  const from = new Date(today.getTime() - 120 * DAY).toISOString().slice(0, 10);
  const to = today.toISOString().slice(0, 10);
  return `PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
SELECT ?film ?label ?date ?image ?links WHERE {
 ?film wdt:P31 wd:Q11424; wdt:P577 ?date; rdfs:label ?label; wikibase:sitelinks ?links.
 FILTER(LANG(?label)="en")
 FILTER(?links >= 4)
 FILTER(?date >= "${from}T00:00:00Z"^^xsd:dateTime && ?date <= "${to}T23:59:59Z"^^xsd:dateTime)
 OPTIONAL { ?film wdt:P18 ?image }
}
ORDER BY DESC(?date) DESC(?links) LIMIT 70`;
}
async function wikidataRows(query: string): Promise<SparqlRow[]> {
  const url = "https://query.wikidata.org/sparql?format=json&query=" + encodeURIComponent(query);
  const response = await fetch(url, {
    headers: { "User-Agent": UA, Accept: "application/sparql-results+json" },
    signal: AbortSignal.timeout(16000),
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Wikidata data unavailable");
  const json: unknown = await response.json();
  const rows = (json as { results?: { bindings?: unknown } })?.results?.bindings;
  if (!Array.isArray(rows)) throw new Error("Invalid Wikidata response");
  return rows.slice(0, 100) as SparqlRow[];
}
/** Verify the earliest recorded release year for each Q-id. A vintage film with a
 * recent restoration/broadcast date must not be advertised as a new release.
 */
async function verifyModernOrigins(films: Array<RecentFilm & { imageFile?: string }>, now: Date) {
  if (!films.length) return [];
  const params = new URLSearchParams({
    action: "wbgetentities", ids: films.map((f) => f.id).join("|"),
    props: "claims", format: "json", formatversion: "2",
  });
  const response = await fetch("https://www.wikidata.org/w/api.php?" + params, {
    headers: { "User-Agent": UA, Accept: "application/json" },
    signal: AbortSignal.timeout(12000),
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Wikidata release-claim verification unavailable");
  const data = await response.json() as { entities?: Record<string, { claims?: { P577?: ReleaseClaim[] } }> };
  return applyReleaseVerification(films, data.entities ?? {}, now);
}
async function commonsImage(fileName: string): Promise<FreeImage | undefined> {
  const params = new URLSearchParams({
    action: "query", prop: "imageinfo", iiprop: "url|extmetadata",
    iiurlwidth: "900", titles: "File:" + fileName, format: "json",
  });
  try {
    const response = await fetch("https://commons.wikimedia.org/w/api.php?" + params, {
      headers: { "User-Agent": UA, Accept: "application/json" },
      signal: AbortSignal.timeout(7000),
      cache: "no-store",
    });
    if (!response.ok) return;
    const data = await response.json() as { query?: { pages?: Record<string, { imageinfo?: CommonsImageInfo[] }> } };
    const page = Object.values(data.query?.pages ?? {})[0];
    return freeImageFromInfo(page?.imageinfo?.[0]); // unverified license -> original illustrated fallback
  } catch { return; } // no network -> safe illustrated fallback
}
async function attachImages(films: Array<RecentFilm & { imageFile?: string }>): Promise<RecentFilm[]> {
  // Avoid excessive traffic to Commons: only check at most eight candidate image files.
  const checked = new Map<string, FreeImage | undefined>();
  const candidates = films.filter((f) => f.imageFile).slice(0, 8);
  for (let i = 0; i < candidates.length; i += 3) {
    await Promise.all(candidates.slice(i, i + 3).map(async (f) => {
      if (!f.imageFile || checked.has(f.imageFile)) return;
      checked.set(f.imageFile, await commonsImage(f.imageFile));
    }));
  }
  return films.map(({ imageFile, ...film }) => {
    const image = imageFile ? checked.get(imageFile) : undefined;
    return image ? { ...film, image } : film;
  });
}
async function obtainFeed(): Promise<Feed> {
  // Browsers in the E2E harness must not depend on the public Wikimedia service.
  if (process.env.CINEMATCH_E2E_TEST_SERVER === "1") return { ...EMPTY };
  try {
    const now = new Date();
    const rows = await wikidataRows(recentQuery(now));
    const parsed = parseRecentFilms(rows, now).slice(0, 40);
    const verified = (await verifyModernOrigins(parsed, now)).slice(0, 24);
    const items = await attachImages(verified);
    if (items.length < 2) throw new Error("No verified recent film entries");
    return { items, updatedAt: now.toISOString(), status: "available", source: "Wikidata" };
  } catch {
    return { ...EMPTY };
  }
}
export async function getRecentFilms(): Promise<Feed> {
  const now = Date.now();
  if (cached && cached.until > now) return cached.value;
  pending ??= obtainFeed();
  try {
    const value = await pending;
    cached = { value, until: now + (value.status === "available" ? 6 * 60 * 60 * 1000 : 15 * 60 * 1000) };
    return value;
  } finally {
    pending = undefined;
  }
}
export async function getRecentFilmById(id: string): Promise<RecentFilm | null> {
  if (!/^Q[1-9][0-9]*$/.test(id)) return null;
  const inMemory = cached?.value.items.find((item) => item.id === id);
  if (inMemory) return inMemory;
  const snapshotItem = getFreshRecentSnapshot()?.items.find((item) => item.id === id);
  if (snapshotItem) return snapshotItem;
  const feed = await getRecentFilms();
  const candidate = feed.items.find((f) => f.id === id);
  if (candidate) return candidate;
  if (process.env.CINEMATCH_E2E_TEST_SERVER === "1") return null;
  try {
    const rows = await wikidataRows(`SELECT ?film ?label ?date ?image WHERE {
VALUES ?film { wd:${id} }
?film wdt:P31 wd:Q11424; rdfs:label ?label; wdt:P577 ?date.
FILTER(LANG(?label)="en")
OPTIONAL { ?film wdt:P18 ?image }
} LIMIT 8`);
    const film = parseRecentFilms(rows)[0];
    if (!film) return null;
    const verified = await verifyModernOrigins([film], new Date());
    if (!verified.length) return null;
    const [res] = await attachImages(verified);
    return res;
  } catch { return null; }
}
