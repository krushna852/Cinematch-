# Trakt integration and backend migration (2026-11-26)

## What was built
- **InsForge edge function `trakt-movies`** (`backend/edge-functions/trakt-movies.ts`, deployed to project `4150f68c-...`).
  Actions: `trending`, `search`, `detail` (metadata + ratings), `ratings`, `image` (poster/backdrop/banner/thumb bytes), `health`.
  Secrets used: `TRAKT_CLIENT_ID` (existing), `CINEMATCH_GATEWAY_TOKEN` (new, shared with the app server only).
  Matching: Trakt id, then IMDb id, then TMDB id (each rejected if the year differs by more than 1), then exact normalised title + year. Never guesses.
  Safety: token required (constant-time compare), id validation, image host allow-list (`media.trakt.tv`), 3 MB image cap, 8 s timeouts, 429 passthrough, 10-minute in-memory cache.
- **Next.js server layer** (`src/lib/trakt/*`): gateway client with a circuit breaker, disk artwork cache (24 h negative cache, atomic writes, in-flight dedupe, 4 parallel fetches), JSON cache with stale-if-error.
- **Routes**: `/api/artwork/{movieId}/{poster|backdrop}`, `/api/artwork/trakt/{traktId}/{poster|backdrop}`, `/api/trakt/trending`, `/api/trakt/search?q=`, `/api/trakt/movie/{movieId}`.
- **UI**: real posters in every rail, search, hero and detail page; banner on hero/detail; Trakt rating, runtime, certification and synopsis on detail; "Trending now" rail; attribution on /credits.
  The branded SVG poster/illustration remains the final fallback for every image.
- Browsers never contact Trakt or its CDN, and never see the Trakt key or gateway token (CSP unchanged: `img-src 'self'`).

## Not done: Gemini
No Gemini secret exists in InsForge, so nothing was integrated; the MovieLens ML recommender is untouched. To add it later: `npx -y @insforge/cli secrets add GEMINI_API_KEY <key>`.

## Operating
- Warm the cache before a demo: `node scripts/warm-artwork.mjs --count 200` (server running). Cached files keep working offline.
- Disable Trakt: unset `TRAKT_GATEWAY_URL`/`TRAKT_GATEWAY_TOKEN`; the app reverts to illustrations.
- CLI note: always `npx -y @insforge/cli ...` (`npx insforge` resolves to a non-existent package).

## Backend migration (InsForge hosted free tier is closing)
1. The gateway is one self-contained Deno file with no InsForge APIs except `Deno.env`. It runs unchanged on Deno Deploy, Supabase Edge Functions or Cloudflare Workers (adapt the default export). Set `TRAKT_CLIENT_ID` and `CINEMATCH_GATEWAY_TOKEN` there and update `TRAKT_GATEWAY_URL`.
2. Cheapest path: port the file into a Next.js route handler and call Trakt directly with `TRAKT_CLIENT_ID` in the Hostinger env, removing the cloud hop.
3. Database/auth: `backend/database/migrations/0001-0007` target Postgres. Move to any Postgres (Neon/Supabase free tier), run the migrations, and replace `src/lib/insforge/rest.ts` / `insforge-repo.ts`. The local `DATA_MODE=dev-fixture` mode (SQLite) needs no cloud and is the safe demo fallback.
4. Export before shutdown: `npx -y @insforge/cli db export` and `backups create`.

## Known limits
- The InsForge project currently has **no tables**; the migrations were not applied. Production mode (`DATA_MODE=insforge`) therefore cannot start until they are applied; the local demo mode is unaffected.
- Trakt allows about 1000 GET requests per 5 minutes per IP; the cache and circuit breaker keep a 5-6 user demo far below that.
