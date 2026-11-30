import { randomUUID } from "node:crypto";
import { getCatalog } from "@/lib/catalog/dev-catalog";
import { assertPersistable } from "@/lib/catalog/persistable";
import { handle, json, opTimestamp, parseBody, parseQuery, rateLimit, readContext, writeContext } from "@/lib/http/api";
import { movieIdBody, movieIdParam } from "@/lib/http/schemas";
import { getRepo } from "@/lib/store/backend";
import { z } from "zod";

export const GET = handle(async (req) => {
  const identity = await readContext(req);
  if (!identity.subject) return json({ items: [] });
  await rateLimit(`watchlist-r:${identity.subject}`, 120, 60);
  const cat = getCatalog();
  const items = (await getRepo()
    .watchlist(identity.subject))
    .flatMap((w) => {
      const movie = cat.get(w.movieId);
      return movie ? [{ movie, addedAt: w.addedAt }] : [];
    });
  return json({ items });
});

export const POST = handle(async (req, _c, requestId) => {
  const w = await writeContext(req, requestId, { bucket: "watchlist" });
  const { movieId } = await parseBody(req, movieIdBody);
  assertPersistable(movieId);
  const repo = getRepo();
  const applied = await repo.addWatchlist(w.identity.subject, movieId, opTimestamp(req)); // idempotent; a late, older request changes nothing
  if (applied) await repo.recordEvent(w.identity.subject, { movieId, type: "watchlist_add", surface: "watchlist", clientEventId: randomUUID() });
  return w.finish(json({ saved: true, movieId, applied }));
});

export const DELETE = handle(async (req, _c, requestId) => {
  const w = await writeContext(req, requestId, { bucket: "watchlist" });
  const { movieId } = parseQuery(req, z.object({ movieId: movieIdParam.shape.id }));
  const repo = getRepo();
  const applied = await repo.removeWatchlist(w.identity.subject, movieId, opTimestamp(req));
  if (applied) await repo.recordEvent(w.identity.subject, { movieId, type: "watchlist_remove", surface: "watchlist", clientEventId: randomUUID() });
  return w.finish(json({ saved: false, movieId, applied }));
});
