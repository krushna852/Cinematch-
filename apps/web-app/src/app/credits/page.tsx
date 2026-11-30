import type { Metadata } from "next";
import { Clapperboard } from "lucide-react";
import { PageIntro } from "@/components/layout/page-intro";

export const metadata: Metadata = { title: "Credits & attribution" };

const linkClass = "section-link underline";

export default function CreditsPage() {
  return (
    <article className="mx-auto max-w-3xl">
      <PageIntro title="Credits & attribution" icon={<Clapperboard size={23} />}>The datasets, artwork and type behind CineMatch AI.</PageIntro>
      <div className="grid gap-4">
        <section className="panel p-5 sm:p-7">
          <h2 className="font-display text-lg font-semibold">Catalogue and community ratings</h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-2">
            MovieLens data from GroupLens powers the catalogue, community ratings and offline evaluation. F. Maxwell Harper and Joseph A. Konstan. 2015. The MovieLens Datasets: History and Context.
            ACM Transactions on Interactive Intelligent Systems 5(4): 19:1-19:19. The University of Minnesota and GroupLens do not endorse CineMatch AI.
          </p>
          <a className={linkClass} href="https://doi.org/10.1145/2827872" target="_blank" rel="noopener noreferrer">Read the MovieLens paper</a>
        </section>
        <section className="panel p-5 sm:p-7">
          <h2 className="font-display text-lg font-semibold">Recent releases</h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-2">
            Recently released titles and release dates come from <a className="underline" href="https://www.wikidata.org/" target="_blank" rel="noopener noreferrer">Wikidata</a> (facts released under CC0).
            Where a film shows a photo, it is a single Wikimedia Commons file whose license was checked; its credit, author and license link appear beside it.
            Otherwise the artwork is an original CineMatch illustration, not an official poster.
          </p>
        </section>
        <section className="panel p-5 sm:p-7">
          <h2 className="font-display text-lg font-semibold">Trending films, posters and banners</h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-2">
            Trending films, search results, ratings, posters and banners are provided through the <a className="underline" href="https://trakt.tv/" target="_blank" rel="noopener noreferrer">Trakt API</a> and
            are fetched and cached by our own server rather than loaded from Trakt directly. When Trakt has no image for a film, an original CineMatch illustration is shown instead.
            CineMatch AI uses Trakt but is not endorsed or certified by Trakt.
          </p>
          <p className="mt-2 text-sm leading-relaxed text-ink-2">This product does not currently use the TMDB API, TMDB images or JustWatch data, and is not endorsed or certified by TMDB.</p>
        </section>
        <section className="panel p-5 sm:p-7">
          <h2 className="font-display text-lg font-semibold">Type and icons</h2>
          <p className="mt-2 text-sm text-ink-2">Inter and Sora use the SIL Open Font License. Lucide icons use the ISC license.</p>
        </section>
      </div>
    </article>
  );
}
