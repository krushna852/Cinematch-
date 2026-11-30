import { NextResponse } from "next/server";
import { ApiError, handle, rateLimit, readContext } from "@/lib/http/api";
import { getAdminRepo } from "@/lib/store/backend";
import { getRepo } from "@/lib/store/backend";

/** Data export: every user-owned table row for the caller, as a JSON download. */
export const GET = handle(async (req, _c, requestId) => {
  const id = await readContext(req);
  if (!id.subject) throw new ApiError(401, "no_identity", "Nothing to export yet.");
  await rateLimit(`export:${id.subject}`, 5, 3600);
  // Through the data port, so the export reads whichever backend holds the data (never a local file by accident).
  const body = { exportedAt: new Date().toISOString(), subjectKind: id.kind, ...(await getRepo().exportSubject(id.subject)) };
  await getRepo().audit(id.subject, "privacy.export", undefined, undefined, requestId);
  await getAdminRepo().recordPrivacyRequest(id.subject, "export", id.subject);
  return new NextResponse(JSON.stringify(body, null, 2), {
    headers: { "content-type": "application/json", "content-disposition": 'attachment; filename="cinematch-data.json"', "cache-control": "private, no-store" },
  });
});
