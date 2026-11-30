"use client";
import { Search } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { logEvent } from "@/lib/client/api";
import { slugify } from "@/lib/catalog/text";

export function HeaderSearch() {
  const path = usePathname();
  return path === "/search" ? null : <div className="site-header-search"><SearchBox /></div>;
}

interface Suggestion {
  id: number;
  title: string;
  year: number | null;
  genres: string[];
}

/** ARIA 1.2 combobox with debounced (250 ms) suggestions. Never steals focus from the input. */
export function SearchBox({ initial = "", autoFocus = false, label = "Site search" }: { initial?: string; autoFocus?: boolean; label?: string }) {
  const router = useRouter();
  const listId = useId();
  const [q, setQ] = useState(initial);
  const [suggestions, setSuggestions] = useState<{ term: string; items: Suggestion[] }>();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [error, setError] = useState(false);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    const run = async () => {
      abort.current?.abort();
      abort.current = new AbortController();
      try {
        const r = await fetch(`/api/search/suggest?q=${encodeURIComponent(term)}`, { signal: abort.current.signal });
        if (!r.ok) throw new Error();
        const result: { items: Suggestion[] } = await r.json();
        setSuggestions({ term, items: result.items });
        setError(false);
        setActive(-1);
      } catch (e) {
        if ((e as Error).name !== "AbortError") setError(true);
      }
    };
    const t = setTimeout(() => void run(), 250);
    return () => {
      clearTimeout(t);
      abort.current?.abort();
    };
  }, [q]);

  const visible = suggestions?.term === q.trim() ? suggestions.items : [];
  const expanded = open && visible.length > 0;

  const go = (s?: Suggestion) => {
    setOpen(false);
    if (s) {
      logEvent(s.id, "search_click", "search");
      router.push(`/movie/${s.id}/${slugify(s.title, s.year)}`);
    } else if (q.trim()) router.push(`/search?q=${encodeURIComponent(q.trim())}`);
  };

  return (
    <form
      role="search"
      aria-label={label}
      className="relative w-full"
      onSubmit={(e) => {
        e.preventDefault();
        go(active >= 0 ? visible[active] : undefined);
      }}
    >
      <label htmlFor={`${listId}-input`} className="sr-only">
        Search movies
      </label>
      <Search size={18} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
      <input
        id={`${listId}-input`}
        className="input pl-10"
        name="q"
        type="search"
        placeholder="Find a movie…"
        autoComplete="off"
        autoFocus={autoFocus}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, visible.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, -1));
          } else if (e.key === "Escape") {
            e.preventDefault(); // Chromium would otherwise clear a type=search field
            setOpen(false);
          }
        }}
        role="combobox"
        aria-expanded={expanded}
        aria-controls={expanded ? listId : undefined}
        aria-autocomplete="list"
        aria-activedescendant={expanded && active >= 0 ? `${listId}-${active}` : undefined}
      />
      {expanded ? (
        <ul id={listId} role="listbox" className="panel absolute z-50 mt-2 w-full overflow-hidden shadow-2xl">
          {visible.map((s, i) => (
            <li key={s.id} id={`${listId}-${i}`} role="option" aria-selected={i === active}>
              <button
                type="button"
                className={`flex w-full min-h-11 items-center justify-between gap-3 px-4 py-2 text-left text-sm hover:bg-surface-2 ${i === active ? "bg-surface-2" : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => go(s)}
              >
                <span className="truncate">{s.title}</span>
                <span className="shrink-0 text-xs text-ink-3">
                  {s.year ?? ""} {s.genres[0] ? `· ${s.genres[0]}` : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="sr-only" aria-live="polite">
        {error ? "Suggestions unavailable" : open && visible.length ? `${visible.length} suggestions` : ""}
      </p>
    </form>
  );
}
