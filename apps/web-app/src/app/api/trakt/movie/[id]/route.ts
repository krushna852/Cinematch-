import { getCatalog } from "@/lib/catalog/dev-catalog";
import { ApiError, handle, json, rateLimit, clientKey } from "@/lib/http/api";
import { movieIdParam } from "@/lib/http/schemas";
import { getTraktDetail } from "@/lib/trakt/service";

/** Trakt metadata and ratings for a MovieLens film, matched by external ids and verified by title + year. */
export const GET = handle<{ id: string }>(async (req, ctx) => {
  await rateLimit(`trakt-movie:${clientKey(req)}`, 120, 60);
  const { id } = movieIdParam.parse(await ctx.params);
  const movie = getCatalog().get(id);
  if (!movie) throw new ApiError(404, "not_found", "Movie not found.");
  const detail = await getTraktDetail(movie);
  if (!detail) throw new ApiError(404, "no_trakt_match", "No verified Trakt match for this movie.", { "Cache-Control": "public, max-age=300" });
  const { images: _images, ...m } = detail.movie;
  return json(
    { movie: m, ratings: detail.ratings, artwork: { poster: `/api/artwork/${id}/poster`, backdrop: `/api/artwork/${id}/backdrop` }, source: "trakt" },
    { cache: "public, s-maxage=3600, stale-while-revalidate=600" },
  );
});
