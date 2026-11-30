#!/usr/bin/env node
/**
 * Post-deployment smoke test. READ-ONLY: it only issues GET requests (plus one POST to a path that must refuse an
 * unauthenticated, cross-origin request), sends no credentials, and writes nothing.
 *
 *   node deployment/hostinger/smoke-test.mjs https://your-domain.example [--allow-http] [--expect-mode insforge]
 *
 * Exit code 0 only when every check passes. Output is one line per check.
 */
const base = (process.argv[2] ?? "").replace(/\/+$/, "");
const allowHttp = process.argv.includes("--allow-http");
const expectMode = process.argv.includes("--expect-mode") ? process.argv[process.argv.indexOf("--expect-mode") + 1] : undefined;
if (!/^https?:\/\//.test(base)) {
  console.error("usage: smoke-test.mjs <base-url> [--allow-http] [--expect-mode insforge|dev-fixture]");
  process.exit(2);
}
if (base.startsWith("http://") && !allowHttp && !/localhost|127\.0\.0\.1/.test(base)) {
  console.error("refusing plain http for a non-local host (pass --allow-http to override)");
  process.exit(2);
}

const results = [];
async function check(name, fn) {
  try {
    const detail = await fn();
    results.push({ name, ok: true, detail });
    console.log(`PASS  ${name}${detail ? `  (${detail})` : ""}`);
  } catch (e) {
    results.push({ name, ok: false, detail: String(e.message ?? e) });
    console.log(`FAIL  ${name}  (${e.message ?? e})`);
  }
}
const get = (p, init = {}) => fetch(base + p, { redirect: "manual", signal: AbortSignal.timeout(15_000), ...init });
const must = (c, m) => {
  if (!c) throw new Error(m);
};

await check("health endpoint is 200 and reports ok", async () => {
  const r = await get("/api/health");
  const j = await r.json();
  must(r.status === 200 && j.status === "ok", `status ${r.status} ${j.status}`);
  must(r.headers.get("cache-control")?.includes("no-store"), "health must be no-store");
  if (expectMode) must(j.mode === expectMode, `data mode is ${j.mode}, expected ${expectMode}`);
  must(!JSON.stringify(j).match(/key|secret|token/i) || !/[A-Za-z0-9_-]{32,}/.test(JSON.stringify(j)), "health output looks like it contains a secret");
  return `mode ${j.mode}, env ${j.env}`;
});

await check("home page renders with the app shell", async () => {
  const r = await get("/");
  const t = await r.text();
  must(r.status === 200, `status ${r.status}`);
  must(/CineMatch/i.test(t), "no CineMatch text in the page");
});

await check("security headers: CSP with nonce, nosniff, frame denial", async () => {
  const r = await get("/");
  const csp = r.headers.get("content-security-policy") ?? "";
  must(/'nonce-[^']+'/.test(csp), "CSP has no nonce");
  must(!/script-src[^;]*'unsafe-inline'/.test(csp.replace(/'strict-dynamic'/g, "")) || /nonce-/.test(csp), "script-src allows unsafe-inline without a nonce");
  must(r.headers.get("x-content-type-options") === "nosniff", "missing nosniff");
  must((r.headers.get("x-frame-options") ?? "").toUpperCase() === "DENY" || /frame-ancestors 'none'/.test(csp), "framing is not denied");
});

if (base.startsWith("https://")) {
  await check("HSTS is sent over https", async () => {
    const h = (await get("/")).headers.get("strict-transport-security") ?? "";
    must(/max-age=\d{6,}/.test(h), `header was "${h}"`);
  });
}

await check("session endpoint issues a guest identity cookie that is httpOnly", async () => {
  const r = await get("/api/session");
  const j = await r.json();
  must(r.status === 200 && typeof j.csrfToken === "string" && j.csrfToken.length > 16, "no CSRF token");
  const setCookie = r.headers.getSetCookie?.() ?? [];
  must(setCookie.some((c) => /^cm_gid=/.test(c) && /HttpOnly/i.test(c) && /SameSite=/i.test(c)), "guest cookie missing or not HttpOnly/SameSite");
  if (base.startsWith("https://")) must(setCookie.some((c) => /^cm_gid=/.test(c) && /Secure/i.test(c)), "guest cookie is not Secure");
  return `kind ${j.kind}`;
});

await check("a state-changing request without CSRF/origin is refused", async () => {
  const r = await get("/api/watchlist", { method: "POST", headers: { "content-type": "application/json", origin: "https://evil.example" }, body: JSON.stringify({ movieId: 1 }) });
  must([401, 403].includes(r.status), `expected 401/403, got ${r.status}`);
});

await check("admin API and admin pages refuse anonymous visitors", async () => {
  for (const p of ["/api/admin/overview", "/api/admin/users", "/api/admin/audit"]) {
    const r = await get(p);
    must([401, 403].includes(r.status), `${p} -> ${r.status}`);
  }
  const page = await get("/admin");
  must([307, 308, 401, 403, 404].includes(page.status) || (page.status === 200 && /sign in|not authori|forbidden/i.test(await page.text())), `/admin -> ${page.status}`);
});

await check("unknown API path answers JSON 404, not an HTML page", async () => {
  const r = await get("/api/does-not-exist");
  must(r.status === 404 && (r.headers.get("content-type") ?? "").includes("json"), `${r.status} ${r.headers.get("content-type")}`);
});

await check("search and a movie page work from the catalogue files", async () => {
  const s = await get("/api/search?q=toy");
  const j = await s.json();
  must(s.status === 200 && Array.isArray(j.items) && j.items.length > 0, "search returned nothing for 'toy'");
  const m = await get(`/movie/${j.items[0].id ?? j.items[0].movie?.id ?? 1}`);
  must(m.status === 200 || m.status === 307 || m.status === 308, `movie page -> ${m.status}`);
});

let latestIds = [];
await check("recent-film API is packaged and returns a valid shape (available or safely unavailable)", async () => {
  // The first call may query public Wikidata (read-only); allow the server's own timeouts to elapse.
  const r = await get("/api/latest", { signal: AbortSignal.timeout(75_000) });
  const j = await r.json();
  must(r.status === 200, `status ${r.status}`);
  must(j.status === "available" || j.status === "unavailable", `unexpected status field ${JSON.stringify(j.status)}`);
  must(Array.isArray(j.items), "items is not an array");
  if (j.status === "available") must(j.items.length >= 2 && j.items.every((f) => /^Q[1-9][0-9]*$/.test(f.id) && f.sourceUrl === "https://www.wikidata.org/wiki/" + f.id), "an item has a non-Q id or a mismatched source link");
  if (j.status === "unavailable") must(j.items.length === 0, "unavailable feed must be empty, never filled with fake items");
  latestIds = j.items.map((f) => f.id);
  return `${j.status}, ${j.items.length} items`;
});

await check("recent-film detail route is packaged: unknown/malformed ids give 404, a feed id renders", async () => {
  must((await get("/latest/not-a-q-id")).status === 404, "malformed id was not 404");
  if (latestIds.length) {
    const r = await get("/latest/" + latestIds[0], { signal: AbortSignal.timeout(30_000) });
    must(r.status === 200 && /Wikidata/.test(await r.text()), `/latest/${latestIds[0]} -> ${r.status}`);
    return "feed item rendered";
  }
  return "feed unavailable; only the 404 path was exercised";
});

await check("PWA: manifest, icon, offline page load; service worker is not cached", async () => {
  for (const p of ["/manifest.webmanifest", "/icon.svg", "/offline"]) must((await get(p)).status === 200, `${p} not 200`);
  const sw = await get("/sw.js");
  must(sw.status === 200, `/sw.js -> ${sw.status}`);
  must(/no-cache|no-store|max-age=0/.test(sw.headers.get("cache-control") ?? ""), `sw.js cache-control is "${sw.headers.get("cache-control")}"`);
});

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
