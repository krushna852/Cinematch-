import { NextResponse, type NextRequest } from "next/server";

/**
 * Per-request nonce Content-Security-Policy (Research Pack 3.6, XSS controls).
 * Design note (ADR-007): a nonce forces dynamic rendering of HTML routes, so HTML is never CDN-cached;
 * cacheability is kept for /api/* public GETs and static assets, which this matcher excludes.
 */
/**
 * `upgrade-insecure-requests` makes WebKit rewrite every subresource of an http://localhost page to https://localhost (no TLS there), so no
 * script loads and the page never hydrates. Chromium and Firefox exempt loopback; WebKit does not. A plain-HTTP loopback origin can only be a
 * local run (production requires an HTTPS APP_ORIGIN and a real host), so the directive is omitted there and kept everywhere else.
 */
export function isPlainHttpLoopback(request: NextRequest): boolean {
  const { protocol, hostname } = request.nextUrl;
  return protocol === "http:" && (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]");
}

export function proxy(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const dev = process.env.NODE_ENV !== "production";
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    // Only Wikimedia Commons (individually license-verified files). The TMDB image host is
    // deliberately NOT listed: TMDB is a closed licensing gate (see docs "TMDB Pipeline and
    // Licensing"). Enabling an approved provider means adding its host here AND in next.config.ts.
    "img-src 'self' data: blob: https://upload.wikimedia.org",
    "font-src 'self' data:",
    `connect-src 'self'${dev ? " ws: wss:" : ""}`,
    "frame-src https://www.youtube-nocookie.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "manifest-src 'self'",
    "worker-src 'self'",
    ...(dev || isPlainHttpLoopback(request) ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");

  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", csp);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("content-security-policy", csp);
  return res;
}

export const config = {
  matcher: [{ source: "/((?!api|_next/static|_next/image|favicon.ico|icon|manifest.webmanifest|sw.js).*)", missing: [{ type: "header", key: "next-router-prefetch" }, { type: "header", key: "purpose", value: "prefetch" }] }],
};
