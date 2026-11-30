# Deployment Checklist (preparation only)

Nothing has been deployed. No DNS, Hostinger site, GitHub remote or cloud resource was touched. Each item is marked **OBSERVED** (seen in a run this project made, with where), **DOCUMENTED** (from the research pack or vendor docs, not verified here), or **OPEN** (an owner decision or an unverified fact).

## 1. Runtime and build

| Item | Status | Detail |
|---|---|---|
| Node 24 | OBSERVED | `engines` is `>=24 <25`; all commands run through `scripts/node24.ps1`. The machine's global Node is v26, which Hostinger does not offer. |
| Hostinger offers Node 18/20/22/24 on Business/Cloud plans | DOCUMENTED | research pack, from Hostinger docs; the owner's plan is OPEN |
| Next.js 16.4.6, `output: "standalone"` | OBSERVED | `next build` produces `.next/standalone/apps/web-app/server.js` |
| Hostinger forces standalone and needs `next.config` as a plain object (not `.cjs`) | DOCUMENTED | already satisfied: `next.config.ts` exports an object |
| Standalone server smoke test | OBSERVED (2026-11-24, local) | started with `node .next/standalone/apps/web-app/server.js` on port 3200 with a throwaway store: `/api/health` 200, `/`, `/discover`, `/api/session`, `/offline`, `/sw.js` 200 in under 0.3 s, manifest and both icon files 200, static CSS 200, unknown `/api/*` returns JSON 404, CSP carries a per-request nonce, HSTS and `X-Frame-Options: DENY` present. Process stopped by PID afterwards. |
| Standalone needs `.next/static` and `public` copied beside `server.js` | OBSERVED | done by hand for the smoke test; Hostinger's build step must do the equivalent. Confirm on the host. |
| Monorepo: app lives in `apps/web-app` | OPEN | whether hPanel deploys from a subdirectory is unverified. The standalone bundle keeps the `apps/web-app` path. |
| Memory for `next build` | OPEN | the local build takes seconds, but the host's limits are unknown |

## 2. Environment variables (names only; values live in the host panel, never in git)

| Variable | Required | Notes |
|---|---|---|
| `APP_ENV=production` | yes | refuses `dev-mock` auth and `dev-fixture` data at start-up (tested) |
| `APP_ORIGIN` | yes | the public https origin; used for the OAuth redirect and same-origin checks |
| `DATA_MODE=insforge` | yes in production | needs `INSFORGE_BASE_URL` + `INSFORGE_SERVER_KEY`; start-up fails fast without them |
| `AUTH_PROVIDER=insforge` | to enable sign-in | needs `INSFORGE_BASE_URL` + `INSFORGE_ANON_KEY`; with `none` the sign-in routes answer 503, never a fake session |
| `INSFORGE_SERVER_KEY` | server only | full-access key. Never `NEXT_PUBLIC_*`; never logged (`redact` covers key/token names) |
| `GUEST_COOKIE_SECRET`, `CSRF_SECRET` | yes | at least 16 characters; use long random values; rotating them signs everyone out of guest identity and invalidates CSRF tokens |
| `TMDB_READ_ACCESS_TOKEN` | not yet | do not set until TMDB has cleared the use (see TMDB document) |
| `PORT`, `HOSTNAME` | host-specific | the standalone server reads both |

A production start with `DATA_MODE=dev-fixture` or `AUTH_PROVIDER=dev-mock` must fail. This is covered by `production-refusal.test.ts`.

## 3. Things that must be true before a first deploy (all OPEN)

1. InsForge migrations 0001-0005 applied and the contract run on the **production** project, after the same procedure passed on the isolated dev target (see the migration checklist). The catalogue table loaded.
2. The SDK dependency decision (see the migration checklist, section 6). `DATA_MODE=insforge` cannot work until `@insforge/sdk` is installed or the adapter is changed to REST.
3. Google OAuth client created with the production callback `https://<domain>/api/auth/oauth/callback`, and that URL in InsForge's allowed redirect list. Dev and production origins kept separate.
4. TMDB written clearance (display use inside an ML product) before any TMDB data is fetched or shown.
5. Domain and HTTPS. HSTS is already sent (two years, includeSubDomains), so test on a subdomain first: a mistake with HSTS is hard to undo for visitors.
6. A decision on rate limiting: the limiter writes a database row per request. Measure it on the target before launch.

## 4. Operations

| Area | Status | Plan |
|---|---|---|
| Health check | OBSERVED | `GET /api/health` returns status, mode and per-component checks. In production it reports InsForge as "configured, not probed": add a real probe (`cm_stats`) before relying on it for alerts. |
| Error monitoring | OPEN | server errors log a request id and a redacted message; no external service is wired. Pick one (owner), and make sure it never receives emails, tokens or subjects. |
| Backups and rollback | OPEN | InsForge backup/restore not verified. Migrations are forward-only. Application rollback = redeploy the previous build; database rollback = restore a backup taken before the migration. |
| Retention | OPEN | no scheduled purge for `rate_limits`, `recommendation_logs`, old events |
| Secrets rotation | OPEN | requires owner authorisation; never done automatically |
| Service worker updates | OBSERVED | `/sw.js` is served `no-cache`, so a fixed worker reaches users on the next visit |
| Privacy | OBSERVED | export, clear-history and admin erasure are implemented and tested; privacy requests store only a hash |

## 5. Smoke test after a future deploy

`/api/health` 200; `/` renders the rails; a guest click records an event; `/api/session` returns a CSRF token; sign-in end to end with the owner; admin pages return 401/403 to a non-admin; response headers include the nonce CSP and HSTS; manifest and icons load; the offline page works; `/sw.js` is `no-cache`.

## 6. What this document does not claim

Hostinger plan support, subdirectory deploys, memory limits, WAF/SSL features and every InsForge behaviour are unverified. No physical-device PWA install was tried.
