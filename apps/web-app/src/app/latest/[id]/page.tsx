import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarDays, ExternalLink, Info, Sparkles } from "lucide-react";
import { CinematicBackdrop } from "@/components/poster/cinematic-backdrop";
import { RecentFilmImage } from "@/components/poster/recent-film-image";
import { getRecentFilmById } from "@/lib/latest/wikidata";
import { formatReleaseDate } from "@/lib/latest/types";

type Params = { id: string };
export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { id } = await params;
  const movie = await getRecentFilmById(id);
  return movie ? { title: movie.title + " · Recent releases", description: "Wikidata release details for " + movie.title + ". CineMatch does not invent plots or movie images." }
    : { title: "Recent film not found" };
}
export default async function RecentFilmPage({ params }: { params: Promise<Params> }) {
  const { id } = await params;
  if (!/^Q[1-9][0-9]*$/.test(id)) notFound();
  const film = await getRecentFilmById(id);
  if (!film) notFound();
  return (
    <article className="space-y-6">
      <Link href="/latest" className="section-link"><ArrowLeft size={16} aria-hidden="true" /> Latest releases</Link>
      <section className="panel detail-banner relative isolate overflow-hidden" aria-label="Recent film details">
        <div className="detail-background absolute inset-0" aria-hidden="true"><CinematicBackdrop title={film.title} /></div>
        <div className="relative z-10 grid gap-6 p-6 sm:grid-cols-[200px_1fr] sm:items-center sm:p-9">
          <div className="mx-auto w-40 overflow-hidden rounded-lg shadow-2xl sm:w-full">
            <RecentFilmImage film={film} priority />
          </div>
          <div>
            <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/20 bg-black/35 px-3 py-1 text-xs text-white/90"><Sparkles size={14} aria-hidden="true" /> Recent film · Wikidata</p>
            <h1 className="detail-title">{film.title}</h1>
            <p className="mt-4 inline-flex items-center gap-2 text-sm text-white/85"><CalendarDays size={16} aria-hidden="true" /> Release date listed by Wikidata: {formatReleaseDate(film, true)}</p>
            <p className="mt-4 max-w-2xl text-sm leading-relaxed text-white/80">This newly listed film comes from Wikidata&apos;s community-maintained release-date records. MovieLens, which powers CineMatch&apos;s personal recommendations and ratings, is a separate historical dataset and does not yet cover this title.</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <a href={film.sourceUrl} target="_blank" rel="noopener noreferrer" className="btn btn-primary inline-flex"><ExternalLink size={16} aria-hidden="true" /> View film source on Wikidata</a>
              {film.image ? <a href={film.image.descriptionUrl} target="_blank" rel="noopener noreferrer" className="btn btn-secondary inline-flex"><ExternalLink size={16} aria-hidden="true" /> Image credit and license</a> : null}
            </div>
            {film.image ? <p className="mt-3 text-xs text-white/70">Image: Wikimedia Commons · {film.image.license}{film.image.author ? " · " + film.image.author : ""}. <a className="underline" target="_blank" rel="noopener noreferrer" href={film.image.licenseUrl}>License terms</a></p> : <p className="mt-3 text-xs text-white/70">Illustration is original CineMatch artwork; a rights-cleared official film poster is not available.</p>}
          </div>
        </div>
      </section>
      <section className="panel flex gap-3 p-5" aria-label="Film metadata limitations">
        <Info size={20} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
        <p className="text-sm text-ink-2">
          Details sourced from <a href={film.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline">Wikidata item {film.id}</a>. Plot, cast, streaming availability, critic scores and MovieLens recommendations have not been independently verified for this film. They are not fabricated or imported from unapproved sources.
        </p>
      </section>
    </article>
  );
}
