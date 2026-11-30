import { getCatalog } from "@/lib/catalog/dev-catalog";
import { ApiError, handle, clientKey, rateLimit } from "@/lib/http/api";
import { movieIdParam } from "@/lib/http/schemas";
import { getArtwork, hasCachedFile, type ArtworkKind } from "@/lib/trakt/artwork";
import { traktConfigured } from "@/lib/trakt/gateway";
import { lookupParams } from "@/lib/trakt/service";

const CACHE = "public, max-age=86400, stale-while-revalidate=604800";

/** Same-origin artwork for a catalogue film. Cache hit -> bytes from disk. Miss -> one server-side fetch via the Trakt gateway.
 * 404 (no artwork / not configured / backend down) makes <PosterImage> fall through to the branded illustration. */
export const GET = handle<{ id: string; kind: string }>(async (req, ctx) => {
  const { id: rawId, kind } = await ctx.params;
  const { id } = movieIdParam.parse({ id: rawId });
  if (kind !== "poster" && kind !== "backdrop") throw new ApiError(404, "not_found", "Unknown artwork kind.");
  if (!traktConfigured()) throw new ApiError(404, "no_artwork", "Artwork is not configured.", { "Cache-Control": "public, max-age=60" });
  const movie = getCatalog().get(id);
  if (!movie) throw new ApiError(404, "not_found", "Movie not found.");
  const key = `m${id}-${kind}`;
  // Only a cache miss costs upstream traffic, so only that path is rate-limited.
  if (!(await hasCachedFile(key))) await rateLimit(`artwork:${clientKey(req)}`, 240, 60);
  const art = await getArtwork(key, { action: "image", kind: kind as ArtworkKind, ...lookupParams(movie) });
  if (!art.found) throw new ApiError(404, "no_artwork", "No artwork available.", { "Cache-Control": art.transient ? "no-store" : "public, max-age=3600" });
  return new Response(new Uint8Array(art.bytes), { headers: { "Content-Type": art.contentType, "Cache-Control": CACHE, "X-Content-Type-Options": "nosniff" } });
});
