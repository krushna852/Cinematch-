"use client";

import Link from "next/link";
import { Sparkles } from "lucide-react";
import { PosterImage } from "@/components/poster/poster-image";
import { logEvent } from "@/lib/client/api";
import { slugify } from "@/lib/catalog/text";
import type { Movie } from "@/lib/catalog/types";
import { CardWatchlistButton } from "./card-watchlist";
import { MovieRating } from "./movie-rating";

export function movieHref(movie: Pick<Movie, "id" | "title" | "year">) {
  return `/movie/${movie.id}/${slugify(movie.title, movie.year)}`;
}

export function MovieCard({
  movie, surface, reason, priority = false, className = "movie-rail-card",
}: {
  movie: Movie;
  surface: string;
  reason?: string;
  priority?: boolean;
  className?: string;
}) {
  return (
    <article className={`movie-card ${className}`} data-testid="movie-card">
      <Link href={movieHref(movie)} prefetch={false} onClick={() => logEvent(movie.id, "click", surface)} className="movie-card-link card-lift">
        <PosterImage movie={movie} width={342} priority={priority} decorative />
        <div className="movie-card-body">
          <h3>{movie.title}</h3>
          <p className="movie-card-meta">
            {movie.year ? <span>{movie.year}</span> : null}
            <MovieRating movie={movie} />
          </p>
          {movie.genres.length ? <p className="movie-card-genres truncate" title={movie.genres.join(", ")}>{movie.genres.slice(0, 2).join(" · ")}</p> : null}
          {reason ? <p className="movie-card-reason"><Sparkles size={13} aria-hidden /> {reason}</p> : null}
        </div>
      </Link>
      {!movie.syncStatus || movie.syncStatus === "linked" ? <CardWatchlistButton movieId={movie.id} title={movie.title} /> : null}
    </article>
  );
}
