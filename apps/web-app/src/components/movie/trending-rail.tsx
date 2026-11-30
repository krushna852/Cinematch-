import Link from "next/link";
import { ExternalLink, Flame, Star } from "lucide-react";
import { PosterImage } from "@/components/poster/poster-image";
import { tryCatalog } from "@/lib/catalog/safe";
import { slugify } from "@/lib/catalog/text";
import type { Movie } from "@/lib/catalog/types";
import { getTraktTrending, imdbCode, type TraktTrending } from "@/lib/trakt/service";

type Index = { byTmdb: Map<number, Movie>; byImdb: Map<string, Movie> };
const indexCache = new WeakMap<Movie[], Index>();

function indexFor(movies: Movie[]): Index {
  let idx = indexCache.get(movies);
  if (!idx) {
    idx = { byTmdb: new Map(), byImdb: new Map() };
    for (const m of movies) {
      if (m.tmdbId) idx.byTmdb.set(m.tmdbId, m);
      const code = imdbCode(m.imdbId);
      if (code) idx.byImdb.set(code, m);
    }
    indexCache.set(movies, idx);
  }
  return idx;
}

/** Catalogue film for a Trakt item, only on a verified external-ID match (TMDB or IMDb) whose year agrees within one. Never guessed from the title alone. */
function catalogueMatch(item: TraktTrending, idx: Index | null): Movie | null {
  if (!idx) return null;
  const hit = (item.tmdbId ? idx.byTmdb.get(item.tmdbId) : undefined) ?? (item.imdbId ? idx.byImdb.get(item.imdbId) : undefined);
  if (!hit) return null;
  if (item.year && hit.year && Math.abs(item.year - hit.year) > 1) return null;
  return hit;
}

const prettyGenre = (g: string) => g.replace(/(^|-)([a-z])/g, (_x, a: string, b: string) => (a ? " " : "") + b.toUpperCase());

/** "Trending now" from Trakt, rendered on the server. Hidden entirely when the gateway is off or unreachable (never faked). */
export async function TrendingRail() {
  const items = (await getTraktTrending(20)).filter((m) => m.traktId && m.title);
  if (!items.length) return null;
  const catalogue = tryCatalog();
  const idx = catalogue.ok ? indexFor(catalogue.data.movies) : null;
  return (
    <section aria-labelledby="rail-trending" className="catalogue-section" data-testid="trending-rail">
      <div className="section-heading">
        <div>
          <h2 id="rail-trending"><Flame size={20} aria-hidden className="inline-block align-[-3px] text-[var(--cm-primary)]" /> Trending now</h2>
          <p>Most-watched films this week, via Trakt. Films outside the MovieLens catalogue open on Trakt.</p>
        </div>
      </div>
      <ul className="rail" role="list" tabIndex={0} aria-label="Trending now - scroll horizontally">
        {items.map((m) => {
          const local = catalogueMatch(m, idx);
          const slug = m.slug && /^[a-z0-9-]{1,120}$/.test(m.slug) ? m.slug : null;
          const body = (
            <>
              <PosterImage
                decorative
                width={342}
                movie={{ title: m.title ?? "", year: m.year, genres: m.genres.map(prettyGenre), posterPath: null, altPosterPath: null, backdropPath: null, artwork: { poster: `/api/artwork/trakt/${m.traktId}/poster` } }}
              />
              <div className="movie-card-body">
                <h3>{m.title}</h3>
                <p className="movie-card-meta">
                  {m.year ? <span>{m.year}</span> : null}
                  {m.rating ? (
                    <span className="movie-rating">
                      <span className="sr-only">{`Trakt rating ${m.rating.toFixed(1)} out of 10`}</span>
                      <Star size={14} fill="currentColor" aria-hidden />
                      <span aria-hidden="true">{m.rating.toFixed(1)}<span className="movie-rating-scale">/10</span></span>
                      <span className="movie-rating-source" aria-hidden="true">Trakt rating</span>
                    </span>
                  ) : null}
                </p>
              </div>
            </>
          );
          return (
            <li key={m.traktId}>
              <article className="movie-card movie-rail-card" data-testid="trending-card">
                {local ? (
                  <Link href={`/movie/${local.id}/${slugify(local.title, local.year)}`} prefetch={false} className="movie-card-link card-lift">{body}</Link>
                ) : slug ? (
                  <a href={`https://trakt.tv/movies/${slug}`} target="_blank" rel="noopener noreferrer" className="movie-card-link card-lift">
                    {body}
                    <span className="sr-only">(opens Trakt in a new tab)</span>
                    <ExternalLink size={13} aria-hidden className="movie-card-external" />
                  </a>
                ) : (
                  <div className="movie-card-link">{body}</div>
                )}
              </article>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
