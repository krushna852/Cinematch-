"use client";
import { Bookmark, BookmarkCheck, Check, EyeOff, Heart, Star } from "lucide-react";
import { useEffect, useState, useTransition } from "react";
import { announceWatchlistChange } from "./card-watchlist";
import { NOT_SAVEABLE_MESSAGE } from "@/lib/catalog/mapping";
import { ApiRequestError, apiWrite, logEvent } from "@/lib/client/api";

interface Initial {
  inWatchlist: boolean;
  feedback: "like" | "not_interested" | null;
  rating: number | null;
  watched: boolean;
}

/** Personal actions. Guests can use all of them (stored against the guest id); optimistic with rollback on error. */
export function MovieActions({ movieId, initial, saveable = true }: { movieId: number; initial: Initial; saveable?: boolean }) {
  const [s, setS] = useState(initial);
  const [msg, setMsg] = useState("");
  const [, start] = useTransition();

  const run = (optimistic: Partial<Initial>, call: () => Promise<unknown>, ok: string) => {
    if (!saveable) {
      setMsg(NOT_SAVEABLE_MESSAGE);
      return;
    }
    const prev = s;
    setS((x) => ({ ...x, ...optimistic }));
    start(async () => {
      try {
        await call();
        if (optimistic.inWatchlist !== undefined) announceWatchlistChange(movieId, optimistic.inWatchlist);
        setMsg(ok);
      } catch (e) {
        setS(prev);
        setMsg(e instanceof ApiRequestError && e.code === "title_not_saveable" ? e.message : e instanceof ApiRequestError && e.status === 429 ? "Slow down a little and try again." : "Could not save that. Please try again.");
      }
    });
  };

  return (
    <div className="mt-6 space-y-4" data-testid="movie-actions">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={`btn ${s.inWatchlist ? "btn-primary" : "btn-secondary"}`}
          aria-pressed={s.inWatchlist}
          onClick={() =>
            s.inWatchlist
              ? run({ inWatchlist: false }, () => apiWrite(`/api/watchlist?movieId=${movieId}`, "DELETE"), "Removed from watchlist")
              : run({ inWatchlist: true }, () => apiWrite("/api/watchlist", "POST", { movieId }), "Saved to watchlist")
          }
        >
          {s.inWatchlist ? <BookmarkCheck size={18} aria-hidden /> : <Bookmark size={18} aria-hidden />}
          {s.inWatchlist ? "In watchlist" : "Add to watchlist"}
        </button>
        <button
          type="button"
          className={`btn ${s.feedback === "like" ? "btn-primary" : "btn-secondary"}`}
          aria-pressed={s.feedback === "like"}
          onClick={() =>
            s.feedback === "like"
              ? run({ feedback: null }, () => apiWrite(`/api/feedback/${movieId}`, "DELETE"), "Like removed")
              : run({ feedback: "like" }, () => apiWrite(`/api/feedback/${movieId}`, "PUT", { state: "like" }), "Liked - your feed will adapt")
          }
        >
          <Heart size={18} aria-hidden fill={s.feedback === "like" ? "currentColor" : "none"} /> Like
        </button>
        <button
          type="button"
          className={`btn ${s.feedback === "not_interested" ? "btn-danger" : "btn-secondary"}`}
          aria-pressed={s.feedback === "not_interested"}
          onClick={() =>
            s.feedback === "not_interested"
              ? run({ feedback: null }, () => apiWrite(`/api/feedback/${movieId}`, "DELETE"), "Undone")
              : run({ feedback: "not_interested" }, () => apiWrite(`/api/feedback/${movieId}`, "PUT", { state: "not_interested" }), "Hidden from your recommendations")
          }
        >
          <EyeOff size={18} aria-hidden /> Not interested
        </button>
        <button
          type="button"
          className={`btn ${s.watched ? "btn-primary" : "btn-secondary"}`}
          aria-pressed={s.watched}
          onClick={() =>
            s.watched
              ? run({ watched: false }, () => apiWrite(`/api/watched?movieId=${movieId}`, "DELETE"), "Removed from history")
              : run({ watched: true }, () => apiWrite("/api/watched", "POST", { movieId }), "Marked as watched")
          }
        >
          <Check size={18} aria-hidden /> {s.watched ? "Watched" : "Mark watched"}
        </button>
      </div>

      <fieldset>
        <legend className="mb-1 text-sm text-ink-2">Your rating</legend>
        <div className="flex items-center gap-1" role="radiogroup" aria-label="Rate this film from 1 to 5 stars">
          {[1, 2, 3, 4, 5].map((n) => {
            const filled = (s.rating ?? 0) >= n;
            return (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={s.rating === n}
                aria-label={`${n} star${n > 1 ? "s" : ""}`}
                className="grid h-11 w-11 place-items-center rounded-md text-gold hover:bg-surface-2"
                onClick={() => run({ rating: n }, () => apiWrite(`/api/ratings/${movieId}`, "PUT", { rating: n }), `Rated ${n}/5`)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowRight" && n < 5) (e.currentTarget.nextElementSibling as HTMLElement | null)?.focus();
                  if (e.key === "ArrowLeft" && n > 1) (e.currentTarget.previousElementSibling as HTMLElement | null)?.focus();
                }}
              >
                <Star aria-hidden fill={filled ? "currentColor" : "none"} />
              </button>
            );
          })}
          {s.rating ? (
            <button type="button" className="btn btn-ghost text-sm" onClick={() => run({ rating: null }, () => apiWrite(`/api/ratings/${movieId}`, "DELETE"), "Rating cleared")}>
              Clear
            </button>
          ) : null}
        </div>
      </fieldset>
      <p role="status" aria-live="polite" className="min-h-5 text-sm text-primary" data-testid="action-status">
        {msg ? <span key={msg} className="action-toast inline-flex">{msg}</span> : null}
      </p>
    </div>
  );
}

export function DetailViewLogger({ movieId }: { movieId: number }) {
  useEffect(() => {
    // Waits for the session bootstrap; a duplicate (React strict-mode re-run) is harmless because events are idempotent per id.
    const t = setTimeout(() => logEvent(movieId, "detail_view", "details"), 300);
    return () => clearTimeout(t);
  }, [movieId]);
  return null;
}
