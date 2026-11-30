"use client";

import { useState } from "react";
import { BrandedPoster } from "./branded-poster";
import type { RecentFilm } from "@/lib/latest/types";

export function RecentFilmImage({ film, decorative = false, priority = false }: {
  film: RecentFilm;
  decorative?: boolean;
  priority?: boolean;
}) {
  const [failedUrl, setFailedUrl] = useState<string>();
  const image = film.image;
  return (
    <div className="poster-frame" data-poster-kind={image && failedUrl !== image.url ? "commons" : "branded"}>
      {image && failedUrl !== image.url ? (
        // eslint-disable-next-line @next/next/no-img-element -- verified Commons image at a fixed provider size
        <img src={image.url} alt={decorative ? "" : `Wikimedia Commons image for ${film.title}`}
          width={image.width} height={image.height} className="h-full w-full object-cover" loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : "auto"} decoding="async" onError={() => setFailedUrl(image.url)} />
      ) : (
        <BrandedPoster title={film.title} year={Number(film.releaseDate.slice(0, 4))} decorative={decorative} />
      )}
    </div>
  );
}
