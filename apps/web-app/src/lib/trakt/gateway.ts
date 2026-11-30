import "server-only";
import { getEnv } from "@/lib/env";

/**
 * Server-side client for the InsForge `trakt-movies` edge function (backend/edge-functions/trakt-movies.ts).
 * The Trakt client id lives only in InsForge secrets; this app holds only the gateway token, server-side.
 * A small circuit breaker keeps pages fast when the cloud is down or rate-limited: after repeated failures the
 * gateway is skipped for a cool-down so callers fall straight through to the local illustrated artwork.
 */
export type GatewayParams = Record<string, string | number | undefined>;
export type GatewayFailure = { ok: false; status: number; code: string };
export type GatewayJson<T> = { ok: true; data: T } | GatewayFailure;
export type GatewayImage = { ok: true; bytes: Buffer; contentType: string } | GatewayFailure;

const TIMEOUT_MS = 8000;
const FAILURE_LIMIT = 3;
const COOL_DOWN_MS = 60_000;
const breaker = { failures: 0, openUntil: 0 };

export function traktConfigured(): boolean {
  const e = getEnv();
  return Boolean(e.TRAKT_GATEWAY_URL && e.TRAKT_GATEWAY_TOKEN);
}

export function resetBreakerForTests() {
  breaker.failures = 0;
  breaker.openUntil = 0;
}

function recordOutcome(status: number, retryAfterSec?: number) {
  if (status >= 500 || status === 429 || status === 0) {
    breaker.failures += 1;
    if (status === 429) breaker.openUntil = Date.now() + Math.max(retryAfterSec ?? 30, 5) * 1000;
    else if (breaker.failures >= FAILURE_LIMIT) breaker.openUntil = Date.now() + COOL_DOWN_MS;
  } else {
    breaker.failures = 0;
  }
}

async function call(params: GatewayParams): Promise<Response | GatewayFailure> {
  const env = getEnv();
  if (!env.TRAKT_GATEWAY_URL || !env.TRAKT_GATEWAY_TOKEN) return { ok: false, status: 503, code: "not_configured" };
  if (Date.now() < breaker.openUntil) return { ok: false, status: 503, code: "circuit_open" };
  const url = new URL(env.TRAKT_GATEWAY_URL);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
  try {
    const res = await fetch(url, {
      headers: { "x-cinematch-token": env.TRAKT_GATEWAY_TOKEN, Accept: "application/json, image/*" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: "error",
      cache: "no-store",
    });
    recordOutcome(res.status, Number(res.headers.get("retry-after")) || undefined);
    return res;
  } catch {
    recordOutcome(0);
    return { ok: false, status: 504, code: "unreachable" };
  }
}

async function failure(res: Response): Promise<GatewayFailure> {
  let code = "upstream_error";
  try {
    const body = (await res.json()) as { error?: unknown };
    if (typeof body.error === "string") code = body.error.slice(0, 40);
  } catch {
    /* non-JSON error body */
  }
  return { ok: false, status: res.status, code };
}

export async function gatewayJson<T>(params: GatewayParams): Promise<GatewayJson<T>> {
  const res = await call(params);
  if (!(res instanceof Response)) return res;
  if (!res.ok) return failure(res);
  try {
    return { ok: true, data: (await res.json()) as T };
  } catch {
    return { ok: false, status: 502, code: "invalid_response" };
  }
}

export async function gatewayImage(params: GatewayParams): Promise<GatewayImage> {
  const res = await call(params);
  if (!(res instanceof Response)) return res;
  if (!res.ok) return failure(res);
  const contentType = res.headers.get("content-type") ?? "";
  if (!/^image\/(webp|jpeg|png)$/.test(contentType)) return { ok: false, status: 502, code: "invalid_response" };
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length === 0 || bytes.length > 3_000_000) return { ok: false, status: 502, code: "invalid_response" };
  return { ok: true, bytes, contentType };
}
