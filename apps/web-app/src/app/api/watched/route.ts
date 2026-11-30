import { randomUUID } from "node:crypto";
import { getCatalog } from "@/lib/catalog/dev-catalog";
import { assertPersistable } from "@/lib/catalog/persistable";
import { handle, json, opTimestamp, parseBody, parseQuery, readContext, writeContext } from "@/lib/http/api";
import { movieIdBody, movieIdParam } from "@/lib/http/schemas";
import { getRepo } from "@/lib/store/backend";
import { z } from "zod";

export const GET = handle(async (req) => {
  const identity = await readContext(req);
  if (!identity.subject) return json({ items: [] });
  const cat = getCatalog();
  const items = (await getRepo()
    .watched(identity.subject))
    .flatMap((w) => {
      const movie = cat.get(w.movieId);
      return movie ? [{ movie, watchedAt: w.watchedAt }] : [];
    });
  return json({ items });
});

export const POST = handle(async (req, _c, requestId) => {
  const w = await writeContext(req, requestId, { bucket: "watched" });
  const { movieId } = await parseBody(req, movieIdBody);
  assertPersistable(movieId);
  const repo = getRepo();
  const applied = await repo.markWatched(w.identity.subject, movieId, opTimestamp(req));
  if (applied) await repo.recordEvent(w.identity.subject, { movieId, type: "watched", surface: "details", clientEventId: randomUUID() });
  return w.finish(json({ watched: true, movieId, applied }));
});

export const DELETE = handle(async (req, _c, requestId) => {
  const w = await writeContext(req, requestId, { bucket: "watched" });
  const { movieId } = parseQuery(req, z.object({ movieId: movieIdParam.shape.id }));
  const applied = await getRepo().unmarkWatched(w.identity.subject, movieId, opTimestamp(req));
  return w.finish(json({ watched: false, movieId, applied }));
});
