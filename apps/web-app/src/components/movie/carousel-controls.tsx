"use client";

import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { SLIDE_INTERVAL_MS, type useAutoplaySlides } from "./use-autoplay-slides";
import type { CSSProperties } from "react";

export function CarouselControls({
  slide, count, label, playbackLabel = "automatic slides",
}: {
  slide: ReturnType<typeof useAutoplaySlides>;
  count: number;
  label: string;
  playbackLabel?: string;
}) {
  if (count < 2) return null;
  return (
    <div className="carousel-controls">
      <div className="carousel-position" aria-hidden="true">
        <span>{String(slide.index + 1).padStart(2, "0")}</span>
        <span className="carousel-progress" key={slide.index}>
          {slide.running ? <span style={{ "--slide-duration": `${SLIDE_INTERVAL_MS}ms` } as CSSProperties} /> : null}
        </span>
        <span>{String(count).padStart(2, "0")}</span>
      </div>
      <div className="carousel-buttons">
        {slide.canToggle ? (
          <button type="button" className="btn carousel-button" aria-label={`${slide.playing ? "Pause" : "Play"} ${playbackLabel}`} onClick={slide.toggle}>
            {slide.playing ? <Pause size={16} aria-hidden /> : <Play size={16} aria-hidden />}
          </button>
        ) : null}
        <button type="button" className="btn carousel-button" aria-label={`Previous ${label}`} onClick={slide.previous}>
          <ChevronLeft size={20} aria-hidden />
        </button>
        <button type="button" className="btn carousel-button" aria-label={`Next ${label}`} onClick={slide.next}>
          <ChevronRight size={20} aria-hidden />
        </button>
      </div>
    </div>
  );
}
