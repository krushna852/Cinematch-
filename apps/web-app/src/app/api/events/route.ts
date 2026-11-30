import { NextResponse } from "next/server";
import { assertPersistable } from "@/lib/catalog/persistable";
import { ApiError, handle, parseBody, writeContext } from "@/lib/http/api";
import { eventBody } from "@/lib/http/schemas";
import { getRepo } from "@/lib/store/backend";

/** Fire-and-forget behaviour log. Idempotent on (subject, clientEventId); duplicates succeed silently. */
export const POST = handle(async (req, _ctx, requestId) => {
  const w = await writeContext(req, requestId, { bucket: "events", limit: 300 });
  const e = await parseBody(req, eventBody);
  assertPersistable(e.movieId);
  if (e.type === "rate" && e.value == null) throw new ApiError(400, "validation_error", "value is required for rate events.");
  const { inserted } = await getRepo().recordEvent(w.identity.subject, e);
  return w.finish(NextResponse.json({ accepted: true, duplicate: !inserted }, { status: 202 }));
});
