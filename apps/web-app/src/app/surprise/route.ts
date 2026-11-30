import { NextResponse, type NextRequest } from "next/server";
import { getDevCatalog } from "@/lib/catalog/dev-catalog";
import { pickSurprise, surpriseCandidates } from "@/lib/services/curation";
import { identityFromRequest } from "@/lib/security/identity";
import { getRepo } from "@/lib/store/backend";

export const dynamic = "force-dynamic";

/** GET /surprise: redirects to a random well-rated title the visitor has not hidden or watched. Never writes data. */
export async function GET(req: NextRequest) {
  const { movies } = getDevCatalog();
  const { subject } = await identityFromRequest(req);
  const exclude = new Set(subject ? [...await getRepo().hiddenIds(subject), ...await getRepo().watchedIds(subject)] : []);
  const pick = pickSurprise(surpriseCandidates(movies, exclude));
  const target = pick ? `/movie/${pick.id}` : "/discover";
  return new NextResponse(null, { status: 307, headers: { Location: target, "Cache-Control": "private, no-store" } });
}
