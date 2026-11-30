import { getDevCatalog } from "@/lib/catalog/dev-catalog";
import { getEnv } from "@/lib/env";
import { handle, json, requirePermission } from "@/lib/http/api";
import { getRepo } from "@/lib/store/backend";
import { loadEvaluation } from "@/lib/services/evaluation";

/** Real numbers only. Anything we cannot measure is reported as null with a reason. */
export const GET = handle(async (req) => {
  await requirePermission(req, "admin.overview");
  const cat = getDevCatalog();
  const withPoster = cat.movies.filter((m) => m.posterPath).length;
  const evaluation = loadEvaluation();
  return json({
    asOf: new Date().toISOString(),
    dataMode: getEnv().DATA_MODE,
    catalogue: { movies: cat.movies.length, source: "MovieLens ml-latest-small (development fixture)" },
    catalogueMapping: { total: cat.mapping.total, linked: cat.mapping.linked, unmapped: cat.mapping.unmapped, noTmdbLink: cat.mapping.noTmdbLink, ambiguousTmdbLink: cat.mapping.ambiguousTmdbLink, unmappedTitles: cat.mapping.unmappedEntries.map((e) => ({ id: e.id, title: e.title, status: e.status })), rule: "ADR-035: persistable only with a unique TMDB link; unmapped titles stay browsable but cannot be saved" },
    posterCoverage: { realPosterPct: cat.movies.length ? (100 * withPoster) / cat.movies.length : 0, visualCardPct: 100, note: "No TMDB enrichment has run; every card uses the branded fallback." },
    engagement: await getRepo().stats(),
    model: { version: "content-tfidf-0.1.0+hybrid-v1", evaluated: !!evaluation },
    unavailable: { dbSizeVsQuota: "InsForge dev project not connected", dau: "needs accumulated real traffic" },
  });
});
