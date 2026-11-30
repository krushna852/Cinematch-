"use client";

import { Bookmark, BookmarkCheck } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { apiWrite, getSession } from "@/lib/client/api";

const WATCHLIST_CHANGE = "cinematch:watchlist-change";
type Change = { movieId: number; saved: boolean };
const WatchlistContext = createContext<{
  ids: Set<number>; pending: Set<number>; ready: boolean; toggle: (movieId: number, title: string) => void;
} | null>(null);

export function announceWatchlistChange(movieId: number, saved: boolean) {
  window.dispatchEvent(new CustomEvent<Change>(WATCHLIST_CHANGE, { detail: { movieId, saved } }));
}

export function CardWatchlistProvider({ children }: { children: ReactNode }) {
  const [ids, setIds] = useState(new Set<number>());
  const [pending, setPending] = useState(new Set<number>());
  const [loadedPath, setLoadedPath] = useState<string>();
  const [notice, setNotice] = useState<{ text: string; id: number } | null>(null);
  const inFlight = useRef(new Set<number>());
  const path = usePathname();
  const router = useRouter();

  useEffect(() => {
    const controller = new AbortController();
    const changes = new Map<number, boolean>();
    const applyChange = (event: Event) => {
      const { movieId, saved } = (event as CustomEvent<Change>).detail;
      changes.set(movieId, saved);
      setIds((current) => {
        const next = new Set(current);
        if (saved) next.add(movieId);
        else next.delete(movieId);
        return next;
      });
    };
    window.addEventListener(WATCHLIST_CHANGE, applyChange);
    if (!path.startsWith("/admin") && !["/offline", "/signin", "/privacy", "/credits", "/about", "/settings", "/how-it-works", "/profile"].includes(path)) {
      void getSession()
        .then(() => {
          if (controller.signal.aborted) return;
          return fetch("/api/watchlist", { signal: controller.signal, cache: "no-store" });
        })
        .then(async (response) => {
          if (!response?.ok) return;
          const data: { items: { movie: { id: number } }[] } = await response.json();
          if (controller.signal.aborted) return;
          const next = new Set(data.items.map(({ movie }) => movie.id));
          for (const [movieId, saved] of changes) {
            if (saved) next.add(movieId);
            else next.delete(movieId);
          }
          setIds(next);
        })
        .catch(() => { /* Keep the last confirmed state. */ })
        .finally(() => { if (!controller.signal.aborted) setLoadedPath(path); });
    }
    return () => {
      controller.abort();
      window.removeEventListener(WATCHLIST_CHANGE, applyChange);
    };
  }, [path]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 4500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  async function toggle(movieId: number, title: string) {
    if (inFlight.current.has(movieId)) return;
    inFlight.current.add(movieId);
    setPending(new Set(inFlight.current));
    const saved = !ids.has(movieId);
    try {
      if (saved) await apiWrite("/api/watchlist", "POST", { movieId });
      else await apiWrite(`/api/watchlist?movieId=${movieId}`, "DELETE");
      announceWatchlistChange(movieId, saved);
      setNotice({ text: saved ? `Saved ${title} to your watchlist.` : `Removed ${title} from your watchlist.`, id: Date.now() });
      if (path === "/watchlist") router.refresh();
    } catch {
      setNotice({ text: "Couldn’t update your watchlist. Try again.", id: Date.now() });
    } finally {
      inFlight.current.delete(movieId);
      setPending(new Set(inFlight.current));
    }
  }

  return (
    <WatchlistContext.Provider value={{ ids, pending, ready: path === loadedPath, toggle: (movieId, title) => { void toggle(movieId, title); } }}>
      {children}
      <div role="status" className="card-toast-region">
        {notice ? <p className="action-toast card-toast" key={notice.id}>{notice.text}</p> : null}
      </div>
    </WatchlistContext.Provider>
  );
}

export function CardWatchlistButton({ movieId, title }: { movieId: number; title: string }) {
  const watchlist = useContext(WatchlistContext);
  if (!watchlist) return null;
  const saved = watchlist.ids.has(movieId);
  return (
    <button type="button" className="btn movie-card-action" aria-pressed={saved}
      aria-label={`${saved ? "Remove" : "Save"} ${title} ${saved ? "from" : "to"} watchlist`}
      disabled={!watchlist.ready || watchlist.pending.has(movieId)} onClick={() => watchlist.toggle(movieId, title)}>
      {saved ? <BookmarkCheck size={16} aria-hidden /> : <Bookmark size={16} aria-hidden />}
    </button>
  );
}
