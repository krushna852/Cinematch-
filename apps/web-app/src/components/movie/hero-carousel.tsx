"use client";

import { ArrowUpRight, CalendarDays, Compass, Film } from "lucide-react";
import Link from "next/link";
import { CinematicBackdrop } from "@/components/poster/cinematic-backdrop";
import { MovieBackdrop } from "@/components/poster/movie-backdrop";
import { PosterImage } from "@/components/poster/poster-image";
import { RecentFilmImage } from "@/components/poster/recent-film-image";
import { logEvent } from "@/lib/client/api";
import type { Movie } from "@/lib/catalog/types";
import { formatReleaseDate, type RecentFilm } from "@/lib/latest/types";
import { CarouselControls } from "./carousel-controls";
import { movieHref } from "./movie-card";
import { MovieRating } from "./movie-rating";
import { useAutoplaySlides } from "./use-autoplay-slides";

/**
 * Cinematic hero. The primary selection is the MovieLens featured list, because those films carry
 * verified, cached poster + landscape artwork. The Wikidata recent-release feed (which usually has no
 * landscape art) only drives the hero when no featured film has artwork, and is otherwise shown in its
 * own "Recently released" rail below, so release-date facts and community ratings are never mixed up.
 */
export function HeroCarousel({ movies, recent }: { movies: Movie[]; recent?: RecentFilm[] }) {
  const useCatalogue = movies.length > 0 && (movies.some((m) => m.artwork?.backdrop) || !recent?.length);
  const count = Math.min(6, useCatalogue ? movies.length : (recent?.length ?? 0));
  const slide = useAutoplaySlides(count);
  const film = useCatalogue ? undefined : recent?.[slide.index];
  const movie = useCatalogue ? movies[slide.index] : undefined;
  const title = film?.title ?? movie?.title;
  if (!title) return null;

  const href = film ? `/latest/${film.id}` : movie ? movieHref(movie) : "/discover";
  const key = film?.id ?? movie?.id;

  return (
    <section className="cinema-hero" aria-roledescription="carousel" aria-label={film ? "Recent releases" : "Featured films"} data-testid="hero" {...slide.interaction}>
      <div key={key} className="cinema-hero-background hero-reveal">
        {movie ? <MovieBackdrop movie={movie} priority={slide.index === 0} /> : (
          <>
            <CinematicBackdrop title={title} />
            <span className="backdrop-credit">CineMatch illustration</span>
          </>
        )}
      </div>
      <div className="cinema-hero-content" aria-live={slide.running ? "off" : "polite"} aria-atomic="true">
        <div key={key} className="hero-reveal cinema-hero-copy">
          <p className="cinema-kicker"><Film size={15} aria-hidden /> {film ? "Recently released" : "Featured films"}</p>
          <h1 title={title}>{title}</h1>
          <div className="cinema-hero-meta">
            {film ? <span><CalendarDays size={16} aria-hidden /> {formatReleaseDate(film)} <span className="hero-source">Wikidata</span></span> : null}
            {movie?.year ? <span>{movie.year}</span> : null}
            {movie ? <MovieRating movie={movie} /> : null}
          </div>
          <p className="cinema-hero-summary">
            {film ? "Explore a recent release from the Wikidata catalogue." : movie?.overview || movie?.genres.slice(0, 3).join(" · ") || "Explore this pick from the CineMatch catalogue."}
          </p>
        </div>
        <div className="cinema-hero-actions">
          <Link href={href} prefetch={false} className="btn btn-primary" onClick={movie ? () => logEvent(movie.id, "click", "hero") : undefined}>
            Movie details <ArrowUpRight size={17} aria-hidden />
          </Link>
          <Link href="/discover" className="btn btn-secondary hero-discover"><Compass size={17} aria-hidden /> Explore</Link>
        </div>
        <div className="cinema-hero-visual" aria-hidden="true">
          <div key={key} className="cinema-hero-poster hero-reveal">
            {film ? <RecentFilmImage film={film} decorative priority={slide.index === 0} /> : movie ? (
              <PosterImage movie={movie} decorative width={500} sizes="(max-width: 640px) 145px, 290px" priority={slide.index === 0} />
            ) : null}
          </div>
        </div>
      </div>
      <p role="status" className="sr-only">{slide.manual ? `Showing ${slide.index + 1} of ${count}: ${title}` : ""}</p>
      <div className="cinema-hero-footer">
        {film?.image ? (
          <a className="hero-credit" href={film.image.descriptionUrl} target="_blank" rel="noopener noreferrer">
            Commons image credit <ArrowUpRight size={12} aria-hidden />
          </a>
        ) : <span className="hero-credit">{movie?.artwork ? "Artwork via Trakt · CineMatch illustration when unavailable" : "CineMatch spotlight"}</span>}
        <CarouselControls slide={slide} count={count} label="featured film" />
      </div>
    </section>
  );
}
