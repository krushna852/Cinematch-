import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { MovieCard } from "./movie-card";
import type { Movie } from "@/lib/catalog/types";

export function Rail({ id, title, movies, surface, reasons, href }: {
  id: string; title: string; movies: Movie[]; surface: string; reasons?: Record<number, string>; href?: string;
}) {
  if (!movies.length) return null;
  return (
    <section aria-labelledby={`rail-${id}`} className="catalogue-section">
      <div className="section-heading">
        <h2 id={`rail-${id}`}>{title}</h2>
        {href ? <Link href={href} className="section-link">View all <span className="sr-only">{title}</span><ArrowRight size={16} aria-hidden /></Link> : null}
      </div>
      <ul className="rail" role="list" tabIndex={0} aria-label={`${title} - scroll horizontally`}>
        {movies.map((movie) => <li key={movie.id}><MovieCard movie={movie} surface={surface} reason={reasons?.[movie.id]} /></li>)}
      </ul>
    </section>
  );
}

export function MovieGrid({ movies, surface, heading = "Movies" }: { movies: Movie[]; surface: string; heading?: string }) {
  return (
    <>
      <h2 className="sr-only">{heading}</h2>
      <ul className="movie-grid" role="list" data-testid="movie-grid">
        {movies.map((movie) => <li key={movie.id}><MovieCard movie={movie} surface={surface} className="w-full" /></li>)}
      </ul>
    </>
  );
}
