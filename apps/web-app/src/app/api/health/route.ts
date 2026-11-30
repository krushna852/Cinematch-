import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { getDevCatalog } from "@/lib/catalog/dev-catalog";
import { getRepo } from "@/lib/store/backend";

export const dynamic = "force-dynamic";

/** Liveness/readiness. Reports component status honestly; no secrets or paths. */
export async function GET() {
  const checks: Record<string, { ok: boolean; detail?: string }> = {};
  try {
    checks.catalogue = { ok: true, detail: `${getDevCatalog().movies.length} movies (MovieLens catalogue)` };
  } catch (e) {
    checks.catalogue = { ok: false, detail: e instanceof Error ? e.name : "error" };
  }
  // Probes the backend that is actually configured: in insforge mode this is one real RPC (cm_stats), never the local file.
  const insforge = getEnv().DATA_MODE === "insforge";
  try {
    checks.store = (await getRepo().ping()) ? { ok: true, detail: insforge ? "insforge (probed)" : "local sqlite (dev)" } : { ok: false };
  } catch {
    checks.store = { ok: false, detail: insforge ? "insforge unreachable" : "local store error" };
  }
  const ready = checks.catalogue.ok && checks.store.ok;
  return NextResponse.json(
    { status: ready ? "ok" : "degraded", mode: getEnv().DATA_MODE, env: getEnv().APP_ENV, checks },
    { status: ready ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
