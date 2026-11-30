import { NextResponse } from "next/server";
import { getRecentFilms } from "@/lib/latest/wikidata";

/** Current Wikidata releases, independently sourced from MovieLens.
 * Cached server-side; never makes clients contact SPARQL directly.
 * Unavailable sources are reported, never replaced with fabricated 2026 titles.
 */
export async function GET() {
  const feed = await getRecentFilms();
  return NextResponse.json(feed, {
    headers: { "Cache-Control": "public, max-age=300, s-maxage=900, stale-while-revalidate=3600" },
  });
}
