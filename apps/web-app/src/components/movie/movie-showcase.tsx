"use client";

import Link from "next/link";
import { ArrowRight, MoveRight } from "lucide-react";
import { useRef, type PointerEvent } from "react";
import { PosterImage } from "@/components/poster/poster-image";
import { logEvent } from "@/lib/client/api";
import type { Movie } from "@/lib/catalog/types";
import { CarouselControls } from "./carousel-controls";
import { movieHref } from "./movie-card";
import { MovieRating } from "./movie-rating";
import { useAutoplaySlides } from "./use-autoplay-slides";

export function MovieShowcase({ movies }: { movies: Movie[] }) {
  const count = Math.min(7, movies.length);
  const slide = useAutoplaySlides(count, { allowMotionOptIn: false });
  const swipeStart = useRef<{ id: number; x: number; y: number } | null>(null);
  const suppressClick = useRef(false);
  const featured = movies[slide.index];

  function startSwipe(event: PointerEvent<HTMLDivElement>) {
    suppressClick.current = false;
    if (event.pointerType !== "touch" || !event.isPrimary) return;
    swipeStart.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
  }

  function finishSwipe(event: PointerEvent<HTMLDivElement>) {
    const start = swipeStart.current;
    swipeStart.current = null;
    if (!start || start.id !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) < 35 || Math.abs(dx) <= Math.abs(dy) * 1.25) return;
    suppressClick.current = true;
    if (dx < 0) slide.next();
    else slide.previous();
  }

  if (!featured) return null;

  return (
    <section className="catalogue-section showcase" aria-roledescription="carousel" aria-labelledby="showcase-title" data-testid="movie-showcase" {...slide.interaction}>
      <div className="section-heading">
        <div><h2 id="showcase-title">The screening room</h2><p>Community favourites, one film at a time.</p></div>
        <Link href="/discover/popular" className="section-link">See popular films <ArrowRight size={16} aria-hidden /></Link>
      </div>
      <div className="showcase-room">
        <div className="showcase-stage" onPointerDown={startSwipe} onPointerUp={finishSwipe} onPointerCancel={() => { swipeStart.current = null; }}
          onDragStart={(event) => event.preventDefault()}
          onClickCapture={(event) => {
            if (event.detail === 0 || !suppressClick.current) return;
            suppressClick.current = false;
            event.preventDefault();
            event.stopPropagation();
          }}>
          {movies.slice(0, count).map((movie, i) => {
            const offset = (i - slide.index + count) % count;
            const position = offset > count / 2 ? offset - count : offset;
            const visible = Math.abs(position) < 2;
            return (
              <div className="showcase-slot" data-position={position} key={movie.id} inert={!visible} aria-hidden={visible ? undefined : true}>
                <div className="showcase-poster">
                  <PosterImage movie={movie} decorative width={342} sizes="(max-width: 640px) 140px, 220px" />
                  <Link href={movieHref(movie)} prefetch={false} className="showcase-poster-link"
                    aria-label={`Movie details: ${movie.title}${movie.year ? ` (${movie.year})` : ""}`}
                    aria-current={position === 0 ? "true" : undefined} tabIndex={visible ? undefined : -1}
                    onClick={() => logEvent(movie.id, "click", "home-showcase")} />
                </div>
              </div>
            );
          })}
        </div>
        <div className="showcase-footer">
          <div className="showcase-caption" aria-live={slide.running ? "off" : "polite"} aria-atomic="true">
            <h3 className="truncate" title={featured.title}>{featured.title}</h3>
            <div className="movie-card-meta">{featured.year ? <span>{featured.year}</span> : null}<MovieRating movie={featured} /></div>
          </div>
          <CarouselControls slide={slide} count={count} label="showcase film" playbackLabel="showcase rotation" />
        </div>
      </div>
      <p className="showcase-swipe"><MoveRight size={15} aria-hidden /> Swipe to explore</p>
    </section>
  );
}
