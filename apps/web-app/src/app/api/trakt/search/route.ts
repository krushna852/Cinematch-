import { z } from "zod";
import { handle, json, parseQuery, rateLimit, clientKey } from "@/lib/http/api";
import { searchTrakt } from "@/lib/trakt/service";

const query = z.object({ q: z.string().trim().min(2).max(100), limit: z.coerce.number().int().min(1).max(20).default(10) });

/** Movie search on Trakt (any film, not only the MovieLens catalogue). */
export const GET = handle(async (req) => {
  await rateLimit(`trakt-search:${clientKey(req)}`, 30, 60);
  const { q, limit } = parseQuery(req, query);
  const items = await searchTrakt(q, limit);
  return json(
    { items: items.map(({ images: _images, ...m }) => ({ ...m, poster: m.traktId ? `/api/artwork/trakt/${m.traktId}/poster` : null })), source: "trakt" },
    { cache: "public, max-age=300, s-maxage=600" },
  );
});
