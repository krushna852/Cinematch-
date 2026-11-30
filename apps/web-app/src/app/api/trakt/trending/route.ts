import { handle, json, rateLimit, clientKey } from "@/lib/http/api";
import { getTraktTrending } from "@/lib/trakt/service";

/** Trending movies from Trakt (via the InsForge gateway). Image paths are replaced with same-origin artwork URLs. */
export const GET = handle(async (req) => {
  await rateLimit(`trakt-trending:${clientKey(req)}`, 60, 60);
  const items = await getTraktTrending(20);
  return json(
    {
      items: items.map(({ images: _images, ...m }) => ({
        ...m,
        poster: m.traktId ? `/api/artwork/trakt/${m.traktId}/poster` : null,
        backdrop: m.traktId ? `/api/artwork/trakt/${m.traktId}/backdrop` : null,
      })),
      source: "trakt",
    },
    { cache: "public, max-age=300, s-maxage=900, stale-while-revalidate=3600" },
  );
});
