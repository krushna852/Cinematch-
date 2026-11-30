import "server-only";
import { ApiError } from "@/lib/http/api";
import { getCatalog } from "./dev-catalog";
import { NOT_SAVEABLE_MESSAGE } from "./mapping";

/**
 * Single gate for every owner-scoped write that references a film. Unknown id -> 404. A browsable film without a stable
 * database identity (ADR-035) -> 409 `title_not_saveable` with a user-facing message, identically on every data backend,
 * so behaviour never depends on which repository happens to be configured.
 */
export function assertPersistable(movieId: number) {
  const movie = getCatalog().get(movieId);
  if (!movie) throw new ApiError(404, "not_found", "Movie not found.");
  if (movie.syncStatus && movie.syncStatus !== "linked") throw new ApiError(409, "title_not_saveable", NOT_SAVEABLE_MESSAGE);
  return movie;
}
