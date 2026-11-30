import { Star } from "lucide-react";
import type { Movie } from "@/lib/catalog/types";

export function MovieRating({ movie }: { movie: Pick<Movie, "avgRating"> }) {
  // Catalogue community averages come from MovieLens, including enriched records.
  if (movie.avgRating == null) return null;

  return (
    <span className="movie-rating">
      <span className="sr-only">{`MovieLens average ${movie.avgRating.toFixed(1)} out of 5`}</span>
      <Star size={14} fill="currentColor" aria-hidden />
      <span aria-hidden="true">{movie.avgRating.toFixed(1)}<span className="movie-rating-scale">/5</span></span>
      <span className="movie-rating-source" aria-hidden="true">MovieLens average</span>
    </span>
  );
}
