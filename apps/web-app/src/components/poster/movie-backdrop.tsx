"use client";

import { useState } from "react";
import { CinematicBackdrop } from "./cinematic-backdrop";
import { isArtworkUrl } from "@/lib/media/tmdb-images";
import type { Movie } from "@/lib/catalog/types";

/**
 * Landscape banner. The cached same-origin artwork (/api/artwork/.../backdrop, never a direct
 * third-party URL) is layered over the original CineMatch illustration; if the banner is missing or
 * fails to load, the illustration stays visible and is labelled as such.
 */
export function MovieBackdrop({ movie, priority = false }: {
  movie: Pick<Movie, "title" | "genres" | "artwork">;
  priority?: boolean;
}) {
  const [failedSrc, setFailedSrc] = useState<string>();
  const src = movie.artwork?.backdrop;
  const showImage = isArtworkUrl(src) && src !== failedSrc;
  return (
    <>
      <CinematicBackdrop title={movie.title} genre={movie.genres[0]} />
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element -- already-sized, same-origin cached artwork
        <img src={src} alt="" aria-hidden="true" width={1280} height={720}
          loading={priority ? "eager" : "lazy"} fetchPriority={priority ? "high" : "auto"} decoding="async"
          onError={() => setFailedSrc(src)} data-testid="backdrop-image"
          className="absolute inset-0 h-full w-full object-cover" />
      ) : <span className="backdrop-credit">CineMatch illustration</span>}
    </>
  );
}
