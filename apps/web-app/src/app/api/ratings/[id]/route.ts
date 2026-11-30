import { randomUUID } from "node:crypto";
import { assertPersistable } from "@/lib/catalog/persistable";
import { handle, json, opTimestamp, parseBody, writeContext } from "@/lib/http/api";
import { movieIdParam, ratingBody } from "@/lib/http/schemas";
import { getRepo } from "@/lib/store/backend";

export const PUT = handle<{ id: string }>(async (req, ctx, requestId) => {
  const w = await writeContext(req, requestId, { bucket: "ratings" });
  const { id } = movieIdParam.parse(await ctx.params);
  const { rating } = await parseBody(req, ratingBody);
  assertPersistable(id);
  const repo = getRepo();
  const applied = await repo.setRating(w.identity.subject, id, rating, opTimestamp(req));
  if (applied) await repo.recordEvent(w.identity.subject, { movieId: id, type: "rate", value: rating, surface: "details", clientEventId: randomUUID() });
  return w.finish(json({ movieId: id, rating, applied }));
});

export const DELETE = handle<{ id: string }>(async (req, ctx, requestId) => {
  const w = await writeContext(req, requestId, { bucket: "ratings" });
  const { id } = movieIdParam.parse(await ctx.params);
  const applied = await getRepo().deleteRating(w.identity.subject, id, opTimestamp(req));
  return w.finish(json({ movieId: id, rating: null, applied }));
});
