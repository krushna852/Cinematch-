"use client";

import { Sparkles } from "lucide-react";
import { useId, type ReactNode } from "react";

/** An opt-in form for a caller that supplies a real natural-language search handler. */
export function RecommendationSearch({ onSearch, pending = false, error, children }: {
  onSearch: (query: string) => void;
  pending?: boolean;
  error?: string;
  children?: ReactNode;
}) {
  const id = useId();
  return (
    <section className="recommendation-panel" aria-labelledby={id + "-title"}>
      <h2 id={id + "-title"}><Sparkles size={20} aria-hidden /> Find a film in your own words</h2>
      <form role="search" aria-label="Natural-language movie search" onSubmit={(event) => {
        event.preventDefault();
        const query = String(new FormData(event.currentTarget).get("query") ?? "").trim();
        if (!pending && query) onSearch(query);
      }}>
        <label className="sr-only" htmlFor={id + "-query"}>Describe the movie you want to watch</label>
        <input className="input" name="query" id={id + "-query"} type="search" placeholder="A slow-burn mystery set in winter…" required autoComplete="off" maxLength={500} />
        <button className="btn btn-ai" type="submit" disabled={pending}>{pending ? "Finding films…" : "Find films"}</button>
      </form>
      <div aria-live="polite" aria-busy={pending}>
        {error ? <p className="mt-3 text-coral-text">{error}</p> : null}
        {pending ? <div className="skeleton mt-3 h-12" aria-hidden="true" /> : children}
      </div>
    </section>
  );
}
