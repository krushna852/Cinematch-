"use client";

import { useEffect, useState, type FocusEvent } from "react";

export const AUTOPLAY_INTERVAL_MS = 6500;
/** Kept for the progress indicator in CarouselControls. */
export const SLIDE_INTERVAL_MS = AUTOPLAY_INTERVAL_MS;

/** Explicit pause and motion-safe automatic progression.
 * - No autoplay in reduced motion unless the visitor deliberately presses Play
 *   (carousels created with `allowMotionOptIn: false` never autoplay in reduced motion).
 * - Pauses on hover, keyboard focus, hidden tabs and while scrolled out of view.
 * - Never advances when there is a single slide.
 * - The interval restarts after every slide change, so a manual click is never followed
 *   by an immediate automatic one.
 * - `manual` is true only after the visitor used Previous/Next, so screen readers are told
 *   about slide changes they caused and are not interrupted by automatic ones.
 * - `running` is true only while the slides are actually advancing on their own.
 */
export function useAutoplaySlides(length: number, { allowMotionOptIn = true } = {}) {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [index, setIndex] = useState(0);
  const [manual, setManual] = useState(false);
  const [autoplay, setAutoplay] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [motionOptIn, setMotionOptIn] = useState(false);
  // Assume visible until an observer says otherwise (no observer: older browsers, tests).
  const [inView, setInView] = useState(true);
  const [tabVisible, setTabVisible] = useState(true);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const syncMotion = () => {
      setReducedMotion(query.matches);
      setMotionOptIn(false);
    };
    const syncVisibility = () => setTabVisible(!document.hidden);
    syncMotion();
    syncVisibility();
    query.addEventListener?.("change", syncMotion);
    document.addEventListener("visibilitychange", syncVisibility);
    return () => {
      query.removeEventListener?.("change", syncMotion);
      document.removeEventListener("visibilitychange", syncVisibility);
    };
  }, []);

  useEffect(() => {
    if (!element || typeof IntersectionObserver === "undefined") return;
    const minimumVisible = 0.15;
    const observer = new IntersectionObserver(([entry]) => setInView(entry.intersectionRatio >= minimumVisible), { threshold: minimumVisible });
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);

  const size = Math.max(1, length);
  const activeIndex = index % size;
  const playing = autoplay && (!reducedMotion || (allowMotionOptIn && motionOptIn));
  const running = playing && inView && tabVisible && !hovered && !focused && length > 1;

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      setManual(false);
      setIndex((n) => (n + 1) % size);
    }, AUTOPLAY_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [running, size, activeIndex]);

  const next = () => { setManual(true); setIndex((n) => (n + 1) % size); };
  const previous = () => { setManual(true); setIndex((n) => (n + size - 1) % size); };
  const toggle = () => {
    if (playing) setAutoplay(false);
    else {
      setAutoplay(true);
      setMotionOptIn(true); // explicit user request overrides initial reduced-motion preference
    }
  };

  return {
    index: activeIndex,
    next,
    previous,
    playing,
    running,
    canToggle: length > 1 && (allowMotionOptIn || !reducedMotion),
    toggle,
    manual,
    interaction: {
      ref: setElement,
      onMouseEnter: () => setHovered(true),
      onMouseLeave: () => setHovered(false),
      onFocusCapture: () => setFocused(true),
      onBlurCapture: (event: FocusEvent<HTMLElement>) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
      },
    },
  };
}
