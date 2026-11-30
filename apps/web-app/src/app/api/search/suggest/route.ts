import { getCatalog } from "@/lib/catalog/dev-catalog";
import { handle, json, parseQuery, rateLimit, clientKey } from "@/lib/http/api";
import { suggestQuery } from "@/lib/http/schemas";

export const GET = handle(async (req) => {
  await rateLimit(`suggest:${clientKey(req)}`, 120, 60);
  const { q } = parseQuery(req, suggestQuery);
  const items = getCatalog().suggest(q, 6).map((m) => ({ id: m.id, title: m.title, year: m.year, genres: m.genres.slice(0, 2), posterPath: m.posterPath }));
  return json({ items }, { cache: "public, s-maxage=60" });
});
