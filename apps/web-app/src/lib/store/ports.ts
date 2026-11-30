import type { Repo } from "./repo";
import type { AdminRepo } from "./admin-repo";

/** Turns every method of a synchronous repository into a promise-returning one (same arguments, awaited result). */
export type Promisified<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => infer R ? (...args: A) => Promise<Awaited<R>> : never;
};

/** The whole server-side data contract. The synchronous SQLite repositories are the reference semantics; every backend implements this. */
export type DataPort = Promisified<Repo> & Promisified<AdminRepo>;

/** Wraps a synchronous object so each method returns a promise. Synchronous throws become rejections (same as a real async backend). */
export function promisify<T extends object>(target: T): Promisified<T> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(target)) {
    if (typeof value === "function") out[key] = async (...args: unknown[]) => (value as (...a: unknown[]) => unknown)(...args);
  }
  return out as Promisified<T>;
}

export type BackendErrorCode =
  | "backend_unavailable" // not configured, unreachable, or the SDK is missing: NEVER answered by falling back to another store
  | "movie_not_found"
  | "invalid_subject"
  | "backend_error";

/** Structured, message-safe error from a data backend. `message` never carries provider internals. */
export class BackendError extends Error {
  constructor(
    readonly code: BackendErrorCode,
    message: string,
    /** Provider text for server logs only (already redacted by the caller); never sent to clients. */
    readonly detail?: string,
  ) {
    super(message);
    this.name = "BackendError";
  }
}
