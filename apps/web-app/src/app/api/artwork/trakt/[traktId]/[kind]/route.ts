import { ApiError, handle, clientKey, rateLimit } from "@/lib/http/api";
import { getArtwork, hasCachedFile, type ArtworkKind } from "@/lib/trakt/artwork";
import { traktConfigured } from "@/lib/trakt/gateway";

/** Same-origin artwork for a Trakt film that is not in the MovieLens catalogue (trending rail). */
export const GET = handle<{ traktId: string; kind: string }>(async (req, ctx) => {
  const { traktId, kind } = await ctx.params;
  if (!/^\d{1,9}$/.test(traktId)) throw new ApiError(400, "bad_request", "Invalid Trakt id.");
  if (kind !== "poster" && kind !== "backdrop") throw new ApiError(404, "not_found", "Unknown artwork kind.");
  if (!traktConfigured()) throw new ApiError(404, "no_artwork", "Artwork is not configured.");
  const key = `t${traktId}-${kind}`;
  if (!(await hasCachedFile(key))) await rateLimit(`artwork-t:${clientKey(req)}`, 240, 60);
  const art = await getArtwork(key, { action: "image", kind: kind as ArtworkKind, trakt: traktId });
  if (!art.found) throw new ApiError(404, "no_artwork", "No artwork available.", { "Cache-Control": art.transient ? "no-store" : "public, max-age=3600" });
  return new Response(new Uint8Array(art.bytes), { headers: { "Content-Type": art.contentType, "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800", "X-Content-Type-Options": "nosniff" } });
});
