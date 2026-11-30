"use client";

/** Browser-side API client. The browser only ever talks to this app's own /api (BFF pattern). */
export interface SessionInfo {
  kind: "guest" | "user" | "anonymous";
  csrfToken: string;
  roles: string[];
  mode: string;
  auth: string;
}

let sessionPromise: Promise<SessionInfo> | null = null;
let sessionValue: SessionInfo | null = null;

export function getSession(force = false): Promise<SessionInfo> {
  if (!sessionPromise || force) {
    sessionValue = null; // never keep serving an old CSRF token while a new session is loading
    sessionPromise = fetch("/api/session", { credentials: "same-origin", cache: "no-store" }).then(async (r) => {
      if (!r.ok) throw new Error("session unavailable");
      return (sessionValue = (await r.json()) as SessionInfo);
    });
    sessionPromise.catch(() => (sessionPromise = null));
  }
  return sessionPromise;
}

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Writes that change one user-owned fact about one movie (feedback, watchlist, watched, rating) are ordered by the SERVER, not by a
 * client-side queue: each request carries a strictly increasing client operation time (`x-op-ts`) and the server ignores any request
 * older than the last one it applied for that (visitor, kind, movie). So "Add" then an immediate "Remove", or a hide then an Undo, can
 * leave at once and in parallel, still land in the user's order, and nothing waits behind a request that may never finish if the visitor
 * navigates away. These writes use `keepalive` so they survive navigation. Event logging carries no operation time: events are
 * idempotent appends and must never be delayed.
 */
const ORDERED_PREFIXES = ["/api/feedback", "/api/watchlist", "/api/watched", "/api/ratings"];
let lastOpTs = 0;
const nextOpTs = () => (lastOpTs = Math.max(Date.now(), lastOpTs + 1));

export function apiWrite<T = unknown>(path: string, method: "POST" | "PUT" | "DELETE", body?: unknown, opts: { keepalive?: boolean } = {}): Promise<T> {
  const pathname = new URL(path, "http://local.invalid").pathname;
  if (ORDERED_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return send<T>(path, method, body, { keepalive: opts.keepalive ?? true, opTs: nextOpTs() });
  }
  return send<T>(path, method, body, opts);
}

async function send<T>(path: string, method: "POST" | "PUT" | "DELETE", body: unknown, opts: { keepalive?: boolean; opTs?: number }): Promise<T> {
  // `sessionValue` is set once the session has loaded; using it avoids a microtask hop when the page is already closing.
  const s = sessionPromise && sessionValue ? sessionValue : await getSession();
  const res = await fetch(path, {
    method,
    credentials: "same-origin",
    keepalive: opts.keepalive,
    headers: { "content-type": "application/json", "x-csrf-token": s.csrfToken, ...(opts.opTs !== undefined ? { "x-op-ts": String(opts.opTs) } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const e = await res.json().catch(() => null);
    throw new ApiRequestError(res.status, e?.error?.code ?? "error", e?.error?.message ?? `Request failed (${res.status})`);
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

const uuid = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : "00000000-0000-4000-8000-" + Math.random().toString(16).slice(2, 14).padEnd(12, "0"));

/** Fire-and-forget event; never blocks navigation and never throws. */
export function logEvent(movieId: number, type: string, surface: string, value?: number): void {
  void apiWrite("/api/events", "POST", { clientEventId: uuid(), movieId, type, surface, ...(value !== undefined ? { value } : {}) }, { keepalive: true }).catch(() => {});
}
