import { getCatalog } from "@/lib/catalog/dev-catalog";
import { ApiError, handle, json, rateLimit, clientKey } from "@/lib/http/api";
import { movieIdParam } from "@/lib/http/schemas";

export const GET = handle<{ id: string }>(async (req, ctx) => {
  await rateLimit(`movie:${clientKey(req)}`, 240, 60);
  const { id } = movieIdParam.parse(await ctx.params);
  const movie = getCatalog().get(id);
  if (!movie) throw new ApiError(404, "not_found", "Movie not found.");
  return json({ movie }, { cache: "public, s-maxage=3600, stale-while-revalidate=600" });
});
