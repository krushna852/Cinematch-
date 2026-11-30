/**
 * Dependency-free InsForge REST client (ADR-036). It replaces `@insforge/sdk`, whose transitive zod 3.25.76 carries an unfixed
 * high advisory. Endpoints are taken from the official InsForge REST docs (`insforge docs db rest-api`, `insforge docs auth rest-api`,
 * read 2026-11-24):
 *   POST /api/database/rpc/{fn}            Authorization: Bearer <key>, JSON body = named arguments
 *   POST /api/auth/email/send-otp          {email}                         -> 202
 *   POST /api/auth/sessions?client_type=server   {method:"otp", email, otp} -> {user, accessToken, refreshToken}
 *   GET  /api/auth/oauth/google?redirect_uri&code_challenge   -> {authUrl}
 *   POST /api/auth/oauth/exchange?client_type=server  {code, code_verifier} -> {user, accessToken, refreshToken}
 *
 * STATUS: DOCUMENTED + LOCALLY TESTED against a stub transport. NOT CLOUD VERIFIED: no isolated target has been approved, so
 * not one request has been sent to a real InsForge project. No retries (a retried non-idempotent RPC could double-apply), a hard
 * timeout, no redirect following, no response text ever reaches the browser, and keys only ever appear in the Authorization header.
 */
import { createHash, randomBytes } from "node:crypto";
import type { InsforgeAuthSdk, SdkResult } from "@/lib/auth/insforge-auth";
import type { RpcClient } from "@/lib/store/insforge-repo";

export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string; signal: AbortSignal; redirect: "error" },
) => Promise<{ status: number; text(): Promise<string> }>;

export interface RestConfig {
  baseUrl: string;
  key: string;
  timeoutMs?: number;
  fetchImpl?: FetchLike;
}

function origin(baseUrl: string): string {
  const u = new URL(baseUrl);
  if (u.protocol !== "https:" && u.hostname !== "localhost" && u.hostname !== "127.0.0.1") throw new Error("InsForge base URL must be https outside localhost.");
  return u.origin;
}

async function request(cfg: RestConfig, method: "GET" | "POST", path: string, body?: unknown): Promise<{ status: number; json: unknown }> {
  const f: FetchLike = cfg.fetchImpl ?? ((url, init) => fetch(url, init));
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), cfg.timeoutMs ?? 8000);
  try {
    const res = await f(`${origin(cfg.baseUrl)}${path}`, {
      method,
      headers: { Authorization: `Bearer ${cfg.key}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }), Accept: "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctl.signal,
      redirect: "error", // never follow a redirect with the key attached
    });
    const text = await res.text();
    let json: unknown = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = { message: text.slice(0, 200) };
      }
    }
    return { status: res.status, json };
  } finally {
    clearTimeout(timer);
  }
}

function errorOf(status: number, json: unknown): { message: string; statusCode: number } {
  const o = (json ?? {}) as Record<string, unknown>;
  const msg = [o.message, o.error, o.hint, o.details].filter((x) => typeof x === "string").join(" | ");
  return { message: msg || `HTTP ${status}`, statusCode: status };
}

/** Server-side data client: the same `{ data, error }` shape the repository adapter already consumes. */
export function createRestRpcClient(cfg: RestConfig): RpcClient {
  return {
    database: {
      async rpc(fn, args = {}) {
        if (!/^cm_[a-z_]+$/.test(fn)) return { data: null, error: { message: `unknown function ${fn}` } };
        let r: { status: number; json: unknown };
        try {
          r = await request(cfg, "POST", `/api/database/rpc/${fn}`, args);
        } catch (e) {
          // Transport failure or timeout: thrown so the repository maps it to backend_unavailable (message carries no response text).
          throw new Error(e instanceof Error ? e.name : "transport_error");
        }
        if (r.status >= 200 && r.status < 300) return { data: r.json, error: null };
        return { data: null, error: errorOf(r.status, r.json) };
      },
    },
  };
}

const b64url = (b: Buffer) => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const pkceChallenge = (verifier: string) => b64url(createHash("sha256").update(verifier).digest());

type Session = { user: { id: string; email?: string }; accessToken: string };
/** Keeps only what the BFF needs; the provider's refresh token is dropped here, so nothing downstream can store it. */
const toSession = (j: unknown): Session | null => {
  const o = j as Session | null;
  if (!o || typeof o.accessToken !== "string" || !o.user || typeof o.user.id !== "string") return null;
  return { user: { id: o.user.id, email: typeof o.user.email === "string" ? o.user.email : undefined }, accessToken: o.accessToken };
};

/** Auth endpoints with the anon key. The refresh token the server returns is discarded: the app keeps its own session cookie. */
export function createRestAuth(cfg: RestConfig): InsforgeAuthSdk {
  async function call<T>(method: "GET" | "POST", path: string, body: unknown, ok: (j: unknown) => T | null): Promise<SdkResult<T>> {
    try {
      const { status, json } = await request(cfg, method, path, body);
      if (status >= 200 && status < 300) {
        const v = ok(json);
        return v === null ? { data: null, error: { message: "unexpected response shape", statusCode: 502 } } : { data: v, error: null };
      }
      return { data: null, error: errorOf(status, json) };
    } catch {
      return { data: null, error: { message: "request failed", statusCode: 503 } };
    }
  }
  return {
    signInWithOtp: ({ email }) => call("POST", "/api/auth/email/send-otp", { email }, (j) => j ?? {}),
    verifyOtp: ({ email, otp, name }) =>
      call("POST", "/api/auth/sessions?client_type=server", { method: "otp", email, otp, ...(name ? { name } : {}) }, toSession),
    async signInWithOAuth(provider, { redirectTo }) {
      const codeVerifier = b64url(randomBytes(32)); // 43 characters, within the documented 43-128
      const q = new URLSearchParams({ redirect_uri: redirectTo, code_challenge: pkceChallenge(codeVerifier) });
      const r = await call("GET", `/api/auth/oauth/${provider}?${q}`, undefined, (j) => {
        const u = (j as { authUrl?: unknown } | null)?.authUrl;
        return typeof u === "string" ? u : null;
      });
      return r.error || !r.data ? { data: null, error: r.error } : { data: { url: r.data, codeVerifier }, error: null };
    },
    exchangeOAuthCode: (code, codeVerifier) =>
      call("POST", "/api/auth/oauth/exchange?client_type=server", { code, code_verifier: codeVerifier }, toSession),
    async signOut() {
      return { data: {}, error: null }; // sign-out is local (session row deleted by the BFF); the provider's tokens were never kept
    },
  };
}
