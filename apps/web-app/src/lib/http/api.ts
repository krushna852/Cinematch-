import "server-only";
import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { ZodError, type ZodType } from "zod";
import { getEnv } from "@/lib/env";
import { sha256Hex, redact } from "@/lib/security/crypto";
import { can, ensureGuest, identityFromRequest, verifyCsrf, type Identity, type Permission } from "@/lib/security/identity";
import { getRepo } from "@/lib/store/backend";
import { BackendError } from "@/lib/store/ports";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly headers?: Record<string, string>,
  ) {
    super(message);
  }
}

export type Ctx<P = Record<string, string>> = { params: Promise<P> };

type Handler<P> = (req: NextRequest, ctx: Ctx<P>, requestId: string) => Promise<NextResponse | Response>;

/** Wraps a route handler with request ids, uniform error bodies and log redaction. */
export function handle<P = Record<string, string>>(fn: Handler<P>) {
  return async (req: NextRequest, ctx: Ctx<P>) => {
    const requestId = randomUUID();
    try {
      const res = await fn(req, ctx, requestId);
      res.headers.set("x-request-id", requestId);
      return res;
    } catch (err) {
      if (err instanceof ApiError) {
        return NextResponse.json({ error: { code: err.code, message: err.message, requestId } }, { status: err.status, headers: { ...err.headers, "x-request-id": requestId } });
      }
      if (err instanceof ZodError) {
        const message = err.issues.map((i) => `${i.path.join(".") || "request"}: ${i.message}`).join("; ");
        return NextResponse.json({ error: { code: "validation_error", message, requestId } }, { status: 400, headers: { "x-request-id": requestId } });
      }
      if (err instanceof BackendError) {
        // Provider detail goes to the server log only. No fallback to another store happens here or anywhere.
        if (err.detail) console.error(`[api:${requestId}] backend ${err.code}:`, redact(err.detail));
        if (err.code === "movie_not_found") return NextResponse.json({ error: { code: "not_found", message: "Movie not found.", requestId } }, { status: 404, headers: { "x-request-id": requestId } });
        if (err.code === "invalid_subject") return NextResponse.json({ error: { code: "bad_request", message: "Invalid request.", requestId } }, { status: 400, headers: { "x-request-id": requestId } });
        return NextResponse.json({ error: { code: "backend_unavailable", message: "The service is temporarily unavailable. Please try again.", requestId } }, { status: 503, headers: { "x-request-id": requestId, "Retry-After": "5" } });
      }
      console.error(`[api:${requestId}]`, redact(err instanceof Error ? `${err.name}: ${err.message}` : String(err)));
      return NextResponse.json({ error: { code: "internal_error", message: "Something went wrong.", requestId } }, { status: 500, headers: { "x-request-id": requestId } });
    }
  };
}

export const noStore = { "Cache-Control": "private, no-store" } as const;

export function json(data: unknown, init?: { status?: number; cache?: string }) {
  return NextResponse.json(data, { status: init?.status ?? 200, headers: { "Cache-Control": init?.cache ?? "private, no-store" } });
}

export function parseQuery<T>(req: NextRequest, schema: ZodType<T>): T {
  return schema.parse(Object.fromEntries(req.nextUrl.searchParams));
}

export async function parseBody<T>(req: NextRequest, schema: ZodType<T>): Promise<T> {
  const text = await req.text();
  if (text.length > 16_384) throw new ApiError(413, "payload_too_large", "Request body is too large.");
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    throw new ApiError(400, "invalid_json", "Request body must be valid JSON.");
  }
  return schema.parse(body);
}

export function clientKey(req: NextRequest): string {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
  return sha256Hex(`${getEnv().CSRF_SECRET}|${ip}`).slice(0, 24);
}

export async function rateLimit(key: string, limit: number, windowSeconds: number) {
  const r = await getRepo().hit(key, limit, windowSeconds);
  if (!r.allowed) {
    throw new ApiError(429, "rate_limited", "Too many requests. Please slow down.", { "Retry-After": String(Math.max(1, r.retryAfter)) });
  }
}

/** Same-origin check for non-GET requests (defence in depth on top of SameSite=Lax and the CSRF token). */
export function assertSameOrigin(req: NextRequest) {
  const origin = req.headers.get("origin");
  const allowed = new Set([new URL(getEnv().APP_ORIGIN).origin, req.nextUrl.origin]);
  if (!origin || !allowed.has(origin)) throw new ApiError(403, "bad_origin", "Cross-origin request rejected.");
}

export interface WriteContext {
  identity: Identity & { subject: string };
  requestId: string;
  /** Applies a freshly-issued guest cookie (if any) to the response. */
  finish: (res: NextResponse) => NextResponse;
}

/** For state-changing owner-scoped endpoints: origin + CSRF + rate limit; owner derived from cookies only. */
export async function writeContext(req: NextRequest, requestId: string, opts: { limit?: number; bucket: string }): Promise<WriteContext> {
  assertSameOrigin(req);
  const { identity, setOn } = await ensureGuest(req, null);
  if (!identity.subject) throw new ApiError(401, "no_identity", "No identity.");
  // CSRF token must come from GET /api/session (bound to the subject).
  if (!verifyCsrf(identity.subject, req.headers.get("x-csrf-token"))) {
    throw new ApiError(403, "csrf_invalid", "Missing or invalid CSRF token.");
  }
  await rateLimit(`${opts.bucket}:${identity.subject}`, opts.limit ?? 60, 60);
  return { identity: identity as WriteContext["identity"], requestId, finish: (res) => (setOn(res), res) };
}

/**
 * Client operation time (`x-op-ts`, epoch milliseconds) used to make a write order-independent. Anything that is not a plain integer, or is
 * more than five minutes ahead of the server clock (a wrong device clock must not be able to block later changes), is ignored.
 */
export function opTimestamp(req: NextRequest): number | undefined {
  const raw = req.headers.get("x-op-ts");
  if (!raw || !/^\d{1,15}$/.test(raw)) return undefined;
  const ts = Number(raw);
  return ts <= Date.now() + 5 * 60_000 ? ts : undefined;
}

export async function readContext(req: NextRequest) {
  return identityFromRequest(req);
}

export async function requirePermission(req: NextRequest, permission: Permission): Promise<Identity & { userId: string }> {
  const identity = await identityFromRequest(req);
  if (identity.kind !== "user") throw new ApiError(401, "unauthenticated", "Sign in required.");
  if (!can(identity, permission)) throw new ApiError(403, "forbidden", "You do not have permission to do that.");
  return identity as Identity & { userId: string };
}
