import { getCatalog } from "@/lib/catalog/dev-catalog";
import { ApiError, handle, json, rateLimit, clientKey } from "@/lib/http/api";
import { movieIdParam } from "@/lib/http/schemas";

export const GET = handle<{ id: string }>(async (req, ctx) => {
  await rateLimit(`similar:${clientKey(req)}`, 240, 60);
  const { id } = movieIdParam.parse(await ctx.params);
  const cat = getCatalog();
  if (!cat.get(id)) throw new ApiError(404, "not_found", "Movie not found.");
  const items = cat.similar(id, 20).map(({ movie, score }) => ({ movie, score: Math.round(score * 1000) / 1000 }));
  return json({ items, method: "TF-IDF cosine top-K neighbours" }, { cache: "public, s-maxage=3600" });
});
