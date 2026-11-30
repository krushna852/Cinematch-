import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { ArrowLeft, ExternalLink, Info, Star, Tags, ChartNoAxesColumn } from "lucide-react";
import { DetailViewLogger, MovieActions } from "@/components/movie/movie-actions";
import { Rail } from "@/components/movie/rail";
import { MovieBackdrop } from "@/components/poster/movie-backdrop";
import { PosterImage } from "@/components/poster/poster-image";
import { SetupNeeded, StatePanel } from "@/components/states";
import { slugify } from "@/lib/catalog/text";
import { tryCatalog } from "@/lib/catalog/safe";
import { getIdentity } from "@/lib/security/identity";
import { getRepo } from "@/lib/store/backend";
import { getTraktDetail } from "@/lib/trakt/service";

type Params = { id: string; slug: string };
function parseId(raw: string): number | null {
  return /^\d{1,9}$/.test(raw) ? Number(raw) : null;
}
function imdbUrl(id?: number | null): string | null {
  return typeof id === "number" && Number.isSafeInteger(id) && id > 0
    ? "https://www.imdb.com/title/tt" + String(id).padStart(7, "0") + "/"
    : null;
}
export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { id } = await params;
  const c = tryCatalog();
  const mid = parseId(id);
  const m = c.ok && mid ? c.data.adapter.get(mid) : null;
  return m
    ? { title: m.title + (m.year ? " (" + m.year + ")" : ""), description: "MovieLens community rating, genres, similar films and personal discovery options for " + m.title + " on CineMatch AI." }
    : { title: "Movie not found" };
}

export default async function MoviePage({ params }: { params: Promise<Params> }) {
  const { id, slug } = await params;
  const c = tryCatalog();
  if (!c.ok) return <SetupNeeded reason={c.reason} />;
  const mid = parseId(id);
  const movie = mid ? c.data.adapter.get(mid) : null;
  if (!movie) notFound();
  const canonical = slugify(movie.title, movie.year);
  if (slug !== canonical) permanentRedirect("/movie/" + movie.id + "/" + canonical);

  const identity = await getIdentity();
  const repo = getRepo();
  const subject = identity.subject;
  const initial = {
    inWatchlist: subject ? await repo.inWatchlist(subject, movie.id) : false,
    feedback: subject ? await repo.getFeedback(subject, movie.id) : null,
    rating: subject ? await repo.getRating(subject, movie.id) : null,
    watched: subject ? (await repo.watchedIds(subject)).includes(movie.id) : false,
  };
  const trakt = await getTraktDetail(movie);
  const similar = c.data.adapter.similar(movie.id, 20);
  const external = imdbUrl(movie.imdbId);
  const histogram = movie.ratingHistogram?.length === 10 ? movie.ratingHistogram : null;
  const histogramMax = histogram ? Math.max(1, ...histogram) : 1;

  return (
    <article className="space-y-8">
      <DetailViewLogger movieId={movie.id} />
      <Link href="/" className="inline-flex min-h-11 items-center gap-2 text-sm text-ink-2 hover:text-primary"><ArrowLeft size={16} aria-hidden="true" /> Back to discovery</Link>
      <section className="panel detail-banner relative isolate overflow-hidden" aria-label="Movie details banner" data-testid="movie-detail-banner">
        <div className="detail-background absolute inset-0"><MovieBackdrop movie={movie} priority /></div>
        <div className="relative z-10 grid gap-6 p-5 sm:grid-cols-[180px_1fr] sm:items-center sm:gap-8 sm:p-8 lg:grid-cols-[240px_1fr] lg:gap-10 lg:p-10">
          <div className="mx-auto w-40 shrink-0 shadow-[0_20px_55px_rgba(0,0,0,.6)] sm:w-full">
            <PosterImage movie={movie} width={500} priority sizes="(max-width: 640px) 160px, 240px" />
          </div>
          <div className="min-w-0">
            <h1 className="detail-title">{movie.title}</h1>
            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-white/85">
              <span>{movie.year ?? "Release year unavailable"}</span>
              {movie.avgRating != null && (
                <span className="inline-flex items-center gap-1 text-amber-200"><Star size={17} fill="currentColor" aria-hidden="true" /> {movie.avgRating.toFixed(2)}/5 <span className="text-white/75">from {movie.ratingCount.toLocaleString()} MovieLens ratings</span></span>
              )}
            </div>
            <ul className="mt-4 flex flex-wrap gap-2" aria-label="Genres">
              {movie.genres.length ? movie.genres.map((genre) => <li key={genre} className="rounded-full border border-white/20 bg-black/35 px-3 py-1 text-xs text-white">{genre}</li>) : <li className="chip">Genre not listed</li>}
            </ul>
            <p className="mt-5 max-w-2xl text-sm leading-relaxed text-white/85">{movie.overview ?? trakt?.movie.overview ?? "Discover why this movie is rated by the MovieLens community, save it to your list and explore similar films. A verified plot synopsis has not been supplied by this dataset."}</p>
            <div className="mt-4"><MovieActions movieId={movie.id} initial={initial} saveable={movie.syncStatus === undefined || movie.syncStatus === "linked"} /></div>
            {external ? (
              <a href={external} target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-teal-200 underline-offset-4 hover:underline" data-testid="movie-imdb-link">
                <ExternalLink size={16} aria-hidden="true" /> Full plot, cast and credits on IMDb <span className="sr-only">(opens in a new tab)</span>
              </a>
            ) : null}
          </div>
        </div>
        <span className="absolute bottom-2 right-4 z-10 hidden text-[10px] text-white/75 sm:block">{movie.artwork ? "Artwork and metadata via Trakt · original illustration when unavailable" : "Original CineMatch illustration · not an official movie still"}</span>
      </section>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(280px,0.8fr)]">
        <section className="panel p-5 sm:p-6" aria-labelledby="movie-about-heading">
          <h2 id="movie-about-heading" className="font-display text-xl font-semibold">About this movie</h2>
          <p className="mt-3 text-sm leading-relaxed text-ink-2">
            {movie.overview ?? trakt?.movie.overview ?? "MovieLens contains the film title, release year, genres and community rating information, but does not include a verified plot description, cast list or director. CineMatch does not invent missing film details."}
          </p>
          <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-5 border-t border-line pt-5 text-sm">
            <div><dt className="text-ink-3">Release year</dt><dd className="mt-1 font-semibold">{movie.year ?? "Unavailable"}</dd></div>
            <div><dt className="text-ink-3">Community ratings</dt><dd className="mt-1 font-semibold tabular-nums">{movie.ratingCount.toLocaleString()}</dd></div>
            <div><dt className="text-ink-3">Average score</dt><dd className="mt-1 font-semibold tabular-nums">{movie.avgRating != null ? movie.avgRating.toFixed(2) + " / 5" : "Not rated"}</dd></div>
            <div><dt className="text-ink-3">Catalogue source</dt><dd className="mt-1 font-semibold">MovieLens</dd></div>
            {trakt?.ratings?.rating ? <div data-testid="trakt-rating"><dt className="text-ink-3">Trakt community rating</dt><dd className="mt-1 font-semibold tabular-nums">{trakt.ratings.rating.toFixed(1)} / 10 <span className="font-normal text-ink-3">({(trakt.ratings.votes ?? 0).toLocaleString()} votes)</span></dd></div> : null}
            {trakt?.movie.runtime ? <div><dt className="text-ink-3">Runtime</dt><dd className="mt-1 font-semibold tabular-nums">{trakt.movie.runtime} min</dd></div> : null}
            {trakt?.movie.certification ? <div><dt className="text-ink-3">Certification</dt><dd className="mt-1 font-semibold">{trakt.movie.certification}</dd></div> : null}
          </dl>
          {movie.communityTags && movie.communityTags.length > 0 ? (
            <div className="mt-6 border-t border-line pt-5" data-testid="movie-community-tags">
              <h3 className="inline-flex items-center gap-2 text-sm font-semibold"><Tags size={16} aria-hidden="true" /> Community tags</h3>
              <p className="mt-1 text-xs text-ink-3">Tags submitted by MovieLens users; not an official plot synopsis.</p>
              <div className="mt-3 flex flex-wrap gap-2">{movie.communityTags.map((tag) => <span key={tag} className="chip">{tag}</span>)}</div>
            </div>
          ) : null}
        </section>

        <section className="panel p-5 sm:p-6" aria-labelledby="rating-breakdown-heading">
          <h2 id="rating-breakdown-heading" className="inline-flex items-center gap-2 font-display text-xl font-semibold"><ChartNoAxesColumn size={20} aria-hidden="true" /> Ratings breakdown</h2>
          {histogram && movie.ratingCount > 0 ? (
            <>
              <p className="mt-2 text-xs text-ink-3">Number of MovieLens ratings at each half-star score.</p>
              <div className="mt-5 space-y-2" data-testid="movie-rating-histogram">
                {histogram.map((count, i) => (
                  <div key={i} className="grid grid-cols-[32px_1fr_44px] items-center gap-3 text-xs">
                    <span className="text-ink-2 tabular-nums">{((i + 1) / 2).toFixed(1)}</span>
                    <div className="h-2 overflow-hidden rounded-full bg-surface-3">
                      <div className="h-full rounded-full bg-amber-400/85" style={{ width: (100 * count / histogramMax) + "%" }} />
                    </div>
                    <span className="text-right text-ink-2 tabular-nums">{count.toLocaleString()}</span>
                  </div>
                ))}
              </div>
            </>
          ) : <p className="mt-3 text-sm text-ink-2">No rating distribution is available for this title.</p>}
        </section>
      </div>

      <aside className="flex items-start gap-3 rounded-xl border border-line bg-surface-1 p-4 text-sm text-ink-2" aria-label="Film data availability">
        <Info className="mt-0.5 shrink-0 text-primary" size={18} aria-hidden="true" />
        <p>Film metadata is sourced from MovieLens{trakt ? ", with posters, banners, synopsis and ratings supplied by Trakt" : ""}. {trakt ? "Original CineMatch artwork is shown whenever a Trakt image is unavailable." : "Original CineMatch artwork is displayed until licensed movie imagery becomes available."} {external ? "For a verified synopsis, cast, crew or trailers, follow the IMDb link above." : "Additional film information requires an authorized external metadata provider."} MovieLens catalogue ID: {movie.id}.</p>
      </aside>

      {similar.length ? (
        <Rail id="similar" title="Similar movies" movies={similar.map((s) => s.movie)} surface="similar"
          reasons={Object.fromEntries(similar.map((s) => [s.movie.id, "Content similarity " + (s.score * 100).toFixed(0) + "%"]))} />
      ) : <StatePanel title="No similar titles yet">This film has too little descriptive data for a content match.</StatePanel>}
    </article>
  );
}
