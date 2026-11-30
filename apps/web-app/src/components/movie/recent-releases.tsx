import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { RecentFilmImage } from "@/components/poster/recent-film-image";
import { formatReleaseDate, type RecentFilm } from "@/lib/latest/types";

/** Day-level date for the feed's "updated" stamp (not a film release date, so no precision handling). */
function formatUpdatedDate(isoDate: string) {
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
    .format(new Date(isoDate + "T12:00:00Z"));
}

export function RecentReleases({ films, updatedAt, grid = false }: { films: RecentFilm[]; updatedAt: string; grid?: boolean }) {
  return (
    <section className={grid ? "recent-release-grid" : "catalogue-section"} aria-labelledby="recent-releases-title" data-testid="recent-releases">
      <div className="section-heading">
        <div>
          <h2 id="recent-releases-title">{grid ? "Release calendar" : "Recently released"}</h2>
          <p>Wikidata · Updated {formatUpdatedDate(updatedAt.slice(0, 10))}</p>
        </div>
        {!grid ? <Link href="/latest" className="section-link">View latest releases <ArrowRight size={16} aria-hidden /></Link> : null}
      </div>
      <ul className={grid ? "movie-grid" : "rail"} tabIndex={grid ? undefined : 0} role="list" aria-label="Recently released titles">
        {films.map((film) => (
          <li key={film.id} className={grid ? "movie-card" : "movie-card movie-rail-card"} data-testid="recent-film-card">
            <Link href={`/latest/${film.id}`} prefetch={false} className="movie-card-link card-lift">
              <RecentFilmImage film={film} decorative />
              <div className="movie-card-body">
                <h3>{film.title}</h3>
                <p className="movie-card-meta">{formatReleaseDate(film)}</p>
              </div>
            </Link>
            {film.image ? <a href={film.image.descriptionUrl} target="_blank" rel="noopener noreferrer" className="movie-image-credit">Image credit and license</a> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
