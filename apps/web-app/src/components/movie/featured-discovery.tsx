"use client";

import { useEffect, useState } from "react";
import { HeroCarousel } from "./hero-carousel";
import { RecentReleases } from "./recent-releases";
import type { Movie } from "@/lib/catalog/types";
import type { RecentFilm } from "@/lib/latest/types";

type ReleaseFeed = { items: RecentFilm[]; updatedAt: string };

export function FeaturedDiscovery({ classics, initial, children }: { classics: Movie[]; initial: ReleaseFeed | null; children?: React.ReactNode }) {
  const [feed, setFeed] = useState<ReleaseFeed | null>(initial);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/latest", { signal: controller.signal })
      .then((r) => r.ok ? r.json() : null)
      .then((result: ({ status?: string } & Partial<ReleaseFeed>) | null) => {
        if (controller.signal.aborted) return;
        if (result?.status === "available" && result.items && result.items.length >= 2 && result.updatedAt) {
          setFeed({ items: result.items, updatedAt: result.updatedAt });
        }
      })
      .catch(() => {/* Retain the verified snapshot or local catalogue spotlight. */});
    return () => controller.abort();
  }, []);

  return (
    <>
      <HeroCarousel movies={classics} recent={feed?.items} />
      {children}
      {feed ? <RecentReleases films={feed.items} updatedAt={feed.updatedAt} /> : null}
    </>
  );
}
