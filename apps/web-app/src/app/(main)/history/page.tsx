import { History } from "lucide-react";
import { PageIntro } from "@/components/layout/page-intro";
import type { Metadata } from "next";
import { MovieGrid } from "@/components/movie/rail";
import { EmptyState, SetupNeeded } from "@/components/states";
import { tryCatalog } from "@/lib/catalog/safe";
import { getIdentity } from "@/lib/security/identity";
import { getRepo } from "@/lib/store/backend";

export const metadata: Metadata = { title: "Watched history" };

export default async function HistoryPage() {
  const c = tryCatalog();
  if (!c.ok) return <SetupNeeded reason={c.reason} />;
  const id = await getIdentity();
  const repo = getRepo();
  const watched = id.subject ? (await repo.watched(id.subject)).flatMap((w) => c.data.adapter.get(w.movieId) ?? []) : [];
  const rated = id.subject ? await repo.ratings(id.subject) : [];
  return (
    <div>
      <PageIntro title="Watched & rated" icon={<History size={23} />} />
      <section className="mt-6" aria-labelledby="w">
        <h2 id="w" className="font-display text-xl font-semibold">Watched</h2>
        <div className="mt-3">{watched.length ? <MovieGrid movies={watched} surface="history" /> : <EmptyState title="No watched films" message="Mark films as watched and they are hidden from recommendations." />}</div>
      </section>
      <section className="mt-10" aria-labelledby="r">
        <h2 id="r" className="font-display text-xl font-semibold">Your ratings</h2>
        {rated.length ? (
          <ul className="panel mt-3 divide-y divide-line">
            {rated.map((r) => {
              const m = c.data.adapter.get(r.movieId);
              return m ? (
                <li key={r.movieId} className="flex items-center justify-between px-4 py-3">
                  <a className="hover:text-primary" href={`/movie/${m.id}`}>{m.title} {m.year ? `(${m.year})` : ""}</a>
                  <span className="text-gold tabular-nums">{r.rating}/5</span>
                </li>
              ) : null;
            })}
          </ul>
        ) : (
          <p className="mt-2 text-ink-2">You have not rated anything yet.</p>
        )}
      </section>
    </div>
  );
}
