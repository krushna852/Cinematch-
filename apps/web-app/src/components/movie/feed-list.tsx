"use client";
import { EyeOff, RefreshCw, Undo2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { MovieCard } from "./movie-card";
import { apiWrite, getSession } from "@/lib/client/api";
import { EmptyState } from "@/components/states";
import type { Movie } from "@/lib/catalog/types";

export interface FeedEntry {
  movie: Movie;
  reasonText: string;
  reasonCode: string;
}

/**
 * Personalised feed. Items already on screen are NEVER reordered: when interactions change the ranking,
 * newly ranked titles wait behind a "New picks for you" pill and are appended below on request.
 */
export function FeedList({ initial, personalised }: { initial: FeedEntry[]; personalised: boolean }) {
  const [shown, setShown] = useState<FeedEntry[]>(initial);
  const [pending, setPending] = useState<FeedEntry[]>([]);
  const [hidden, setHidden] = useState<Map<number, FeedEntry>>(new Map());
  const [isPersonal, setIsPersonal] = useState(personalised);
  const shownIds = useRef(new Set(initial.map((e) => e.movie.id)));

  const refresh = useCallback(async () => {
    try {
      await getSession();
      const r = await fetch("/api/feed?limit=24", { cache: "no-store" });
      if (!r.ok) return;
      const data = await r.json();
      setIsPersonal(data.personalised);
      const fresh: FeedEntry[] = data.items.filter((i: FeedEntry) => !shownIds.current.has(i.movie.id));
      setPending(fresh);
    } catch {
      /* offline: keep what is on screen */
    }
  }, []);

  useEffect(() => {
    const onVisible = () => document.visibilityState === "visible" && void refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  const hide = async (e: FeedEntry) => {
    setHidden((h) => new Map(h).set(e.movie.id, e));
    try {
      await apiWrite(`/api/feedback/${e.movie.id}`, "PUT", { state: "not_interested" });
      void refresh();
    } catch {
      setHidden((h) => {
        const n = new Map(h);
        n.delete(e.movie.id);
        return n;
      });
    }
  };
  const undo = async (e: FeedEntry) => {
    // Do not claim Undo succeeded before the server confirms it. Otherwise a user can
    // navigate away after the card reappears but before DELETE completes, leaving it
    // hidden on the next page. On failure keep the Undo action available for retry.
    try {
      await apiWrite(`/api/feedback/${e.movie.id}`, "DELETE");
      setHidden((h) => {
        const n = new Map(h);
        n.delete(e.movie.id);
        return n;
      });
      void refresh();
    } catch {
      // Keep the hidden state and retry action visible; no false success.
    }
  };

  const reveal = () => {
    pending.forEach((p) => shownIds.current.add(p.movie.id));
    setShown((s) => [...s, ...pending]);
    setPending([]);
  };

  return (
    <div>
      <p className="text-sm text-ink-2" data-testid="feed-mode">
        {isPersonal ? "Personalised from your activity. Click, like or hide titles and your feed adapts." : "Popular picks while we learn your taste: click a few films to personalise."}
      </p>
      <div aria-live="polite">
        {pending.length > 0 ? (
          <button type="button" className="btn btn-ai fade-in mt-3" onClick={reveal} data-testid="new-picks">
            <RefreshCw size={16} aria-hidden /> New picks for you ({pending.length})
          </button>
        ) : null}
      </div>
      <h2 className="sr-only">Recommended films</h2>
      {!shown.length ? <EmptyState title="No picks to show yet" message="Explore the catalogue to find films you like." href="/discover" /> : null}
      <ul className="movie-grid mt-5" role="list" data-testid="feed-grid">
        {shown.map((e) => {
          const h = hidden.get(e.movie.id);
          return (
            <li key={e.movie.id}>
              {h ? (
                <div className="poster-frame grid place-items-center p-3 text-center text-sm text-ink-2">
                  <div>
                    <p>Hidden from your feed</p>
                    <button type="button" className="btn btn-secondary mt-2" onClick={() => undo(e)}>
                      <Undo2 size={16} aria-hidden /> Undo
                    </button>
                  </div>
                </div>
              ) : (
                <div className="relative">
                  <MovieCard movie={e.movie} surface="feed" reason={e.reasonText} className="w-full" />
                  <button
                    type="button"
                    aria-label={`Not interested in ${e.movie.title}`}
                    className="btn movie-card-action left-auto right-1.5"
                    onClick={() => hide(e)}
                  >
                    <EyeOff size={18} aria-hidden />
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
