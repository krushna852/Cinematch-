import type { Metadata } from "next";
import { Bookmark } from "lucide-react";
import { PageIntro } from "@/components/layout/page-intro";
import { MovieGrid } from "@/components/movie/rail";
import { EmptyState, SetupNeeded } from "@/components/states";
import { tryCatalog } from "@/lib/catalog/safe";
import { getIdentity } from "@/lib/security/identity";
import { getRepo } from "@/lib/store/backend";

export const metadata: Metadata = { title: "Watchlist" };

export default async function WatchlistPage() {
  const c = tryCatalog();
  if (!c.ok) return <SetupNeeded reason={c.reason} />;
  const id = await getIdentity();
  const movies = id.subject ? (await getRepo().watchlist(id.subject)).flatMap((w) => c.data.adapter.get(w.movieId) ?? []) : [];
  return (
    <div>
      <PageIntro title="Your watchlist" icon={<Bookmark size={23} />}>
        {id.kind !== "user" ? "Saved on this device as a guest. Sign in to keep it across devices." : "The films you’ve saved for later."}
      </PageIntro>
      <div className="mt-6">
        {movies.length ? <MovieGrid movies={movies} surface="watchlist" /> : <EmptyState title="Nothing saved yet" message="Save films to watch later and they will appear here." href="/" />}
      </div>
    </div>
  );
}
