import { randomUUID } from "node:crypto";
import { assertPersistable } from "@/lib/catalog/persistable";
import { handle, json, opTimestamp, parseBody, writeContext } from "@/lib/http/api";
import { feedbackBody, movieIdParam } from "@/lib/http/schemas";
import { getRepo } from "@/lib/store/backend";

export const PUT = handle<{ id: string }>(async (req, ctx, requestId) => {
  const w = await writeContext(req, requestId, { bucket: "feedback" });
  const { id } = movieIdParam.parse(await ctx.params);
  const { state } = await parseBody(req, feedbackBody);
  assertPersistable(id);
  const repo = getRepo();
  const applied = await repo.setFeedback(w.identity.subject, id, state, opTimestamp(req));
  // A request that arrived after a newer undo/redo is ignored completely, including its event: otherwise a stale hide would still lower the film's score.
  if (applied) await repo.recordEvent(w.identity.subject, { movieId: id, type: state === "like" ? "like" : "not_interested", surface: "details", clientEventId: randomUUID() });
  return w.finish(json({ movieId: id, state: applied ? state : undefined, applied }));
});

/** Undo: removes the stored state so a hidden title can reappear. */
export const DELETE = handle<{ id: string }>(async (req, ctx, requestId) => {
  const w = await writeContext(req, requestId, { bucket: "feedback" });
  const { id } = movieIdParam.parse(await ctx.params);
  const applied = await getRepo().clearFeedback(w.identity.subject, id, opTimestamp(req));
  return w.finish(json({ movieId: id, state: applied ? null : undefined, applied }));
});
