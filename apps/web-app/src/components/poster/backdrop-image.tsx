"use client";
import { useState } from "react";
import { isArtworkUrl } from "@/lib/media/tmdb-images";

/**
 * Cached landscape banner (same-origin /api/artwork/.../backdrop) layered over the original illustration.
 * If the image is missing or fails, it renders nothing and the illustration underneath stays visible.
 * A dark left-to-right shade keeps the overlaid text readable on any photograph.
 */
export function BackdropImage({ src, priority = false }: { src?: string | null; priority?: boolean }) {
  const [failed, setFailed] = useState(false);
  if (!isArtworkUrl(src) || failed) return null;
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element -- already-sized, same-origin cached artwork */}
      <img
        key={src}
        src={src}
        alt=""
        aria-hidden="true"
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        decoding="async"
        onError={() => setFailed(true)}
        data-testid="backdrop-image"
        className="absolute inset-0 h-full w-full object-cover"
      />
      <div className="absolute inset-0 bg-gradient-to-r from-[#0a1222]/95 via-[#0a1222]/70 to-[#0a1222]/30" />
      <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-[#0a1222]/80 to-transparent" />
    </>
  );
}
