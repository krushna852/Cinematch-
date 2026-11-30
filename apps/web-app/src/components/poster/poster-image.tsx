"use client";
import { useState } from "react";
import { posterChain, type PosterSource } from "@/lib/media/tmdb-images";
import { BrandedPoster } from "./branded-poster";

export interface PosterMovie extends PosterSource {
  year?: number | null;
  genres?: string[];
}

/**
 * Poster with an ordered fallback chain. A failed image advances to the next candidate; once the chain
 * is exhausted (or empty) the branded SVG renders, so every card always shows a proper visual.
 */
export function PosterImage({ movie, width = 342, priority = false, sizes, decorative = false }: { movie: PosterMovie; width?: number; priority?: boolean; sizes?: string; decorative?: boolean }) {
  const chain = posterChain(movie, width);
  const [failed, setFailed] = useState(0);
  const current = chain[failed];
  return (
    <div className="poster-frame" data-testid="poster" data-poster-kind={current ? current.kind : "branded"}>
      {current ? (
        // eslint-disable-next-line @next/next/no-img-element -- TMDB serves pre-sized images; sizes are validated in tmdb-images.ts
        <img
          key={current.src}
          src={current.src}
          srcSet={current.srcSet}
          sizes={sizes ?? "(max-width: 480px) 45vw, (max-width: 768px) 30vw, 200px"}
          alt={decorative ? "" : `Poster for ${movie.title}`}
          width={width}
          height={Math.round(width * 1.5)}
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : "auto"}
          decoding="async"
          onError={() => setFailed((n) => n + 1)}
          className="h-full w-full object-cover"
        />
      ) : (
        <BrandedPoster title={movie.title} year={movie.year} genre={movie.genres?.[0]} decorative={decorative} />
      )}
    </div>
  );
}
