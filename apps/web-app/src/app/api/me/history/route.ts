import { handle, json, writeContext } from "@/lib/http/api";
import { getAdminRepo } from "@/lib/store/backend";
import { getRepo } from "@/lib/store/backend";

/** Clears the caller's own behavioural data (events, watchlist, ratings, feedback, watched). */
export const DELETE = handle(async (req, _c, requestId) => {
  const w = await writeContext(req, requestId, { bucket: "clear-history", limit: 5 });
  await getRepo().clearHistory(w.identity.subject);
  await getRepo().audit(w.identity.subject, "privacy.clear_history", undefined, undefined, requestId);
  await getAdminRepo().recordPrivacyRequest(w.identity.subject, "clear_history", w.identity.subject);
  return w.finish(json({ cleared: true }));
});
