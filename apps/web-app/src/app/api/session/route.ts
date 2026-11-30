import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { handle, noStore } from "@/lib/http/api";
import { csrfTokenFor, ensureGuest } from "@/lib/security/identity";

/** Bootstraps the first-party guest identity and returns the subject-bound CSRF token. */
export const GET = handle(async (req) => {
  const { identity, setOn } = await ensureGuest(req, null);
  const res = NextResponse.json(
    {
      kind: identity.kind,
      csrfToken: csrfTokenFor(identity.subject!),
      roles: identity.roles,
      mode: getEnv().DATA_MODE,
      auth: getEnv().AUTH_PROVIDER === "dev-mock" ? "dev-mock" : getEnv().AUTH_PROVIDER === "insforge" ? "insforge" : "unavailable",
    },
    { headers: noStore },
  );
  setOn(res);
  return res;
});
