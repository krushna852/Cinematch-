# CineMatch AI

CineMatch AI is a film-discovery web app and installable PWA. Visitors browse a MovieLens-based catalogue, search, get explainable recommendations, and keep a watchlist, ratings and watch history. It recommends films; it does not stream or host them.

It was built as a B.Sc. Data Science capstone: a TypeScript/Next.js application on top of a Python/scikit-learn recommendation pipeline, with a PostgreSQL backend (InsForge) and an optional Trakt gateway for posters and banners.

## What is in this archive

| Path | Contents |
|---|---|
| `apps/web-app` | Next.js 16 / React 19 / TypeScript application (UI, API routes, ranking engine, PWA, tests) |
| `machine-learning` | Python pipeline: features, TF-IDF similarity, evaluation, ablation study, catalogue exporters |
| `backend/database/migrations` | PostgreSQL migrations `0001`-`0007` (tables, row-level security, server RPC functions, retention) |
| `backend/edge-functions/trakt-movies.ts` | Self-contained gateway function for Trakt trending, search, ratings and artwork |
| `scripts` | Catalogue setup, InsForge apply helper, Wikidata refresh, artwork warm-up, data-quality checks, release packager |
| `deployment/hostinger` | Hosting notes, production environment template, post-deploy smoke test |
| `docs` | Setup guides, architecture decisions, academic report and ML ablation results |
| `tests` | Python tests and fixtures |

Not included, by design: `node_modules`, build output, real `.env` files, credentials, and the MovieLens data (it may not be redistributed; one command rebuilds it, see `docs/DATA_SETUP.md`).

## Requirements

- **Node.js 24.x** and npm 11 (`.nvmrc` says `24`; `engines` enforces it)
- **Python 3.12** (only for the catalogue/ML tooling)
- Optional for a real backend: an [InsForge](https://insforge.dev) project and `npx -y @insforge/cli` (see `docs/BACKEND_SETUP.md`)

## Quick start (local development, no cloud account)

```bash
npm ci

# 1. Build the catalogue the app reads (downloads MovieLens from GroupLens, verifies its checksum)
python -m venv machine-learning/.venv
machine-learning/.venv/bin/python -m pip install -r machine-learning/requirements.txt     # Windows: machine-learning\.venv\Scripts\python.exe
machine-learning/.venv/bin/python scripts/setup-catalogue.py

# 2. Configure
cp .env.example apps/web-app/.env.local
#   set GUEST_COOKIE_SECRET and CSRF_SECRET to long random values;
#   set DEV_CATALOG_DIR to the absolute path of data/processed/dev-catalog

# 3. Run
npm run dev            # http://localhost:3000
```

With `DATA_MODE=dev-fixture` and `AUTH_PROVIDER=dev-mock` (the template defaults) the app uses a local SQLite store and a **clearly labelled test sign-in**. That mode is for development and automated tests only; the app refuses to start with it when `APP_ENV=production`.

## Commands

| Command | Purpose |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and server |
| `npm run typecheck` / `npm run lint` | TypeScript and ESLint |
| `npm test` | Vitest unit and component tests |
| `npx playwright install chromium` then `npm run test:e2e -w apps/web-app -- --project=chromium` | Browser tests (build first; they start their own server on port 3100) |
| `cd machine-learning && python -m pytest -q` | Python tests |

## Going live

1. **Backend:** create and link an InsForge project, apply the migrations and seed the catalogue - `docs/BACKEND_SETUP.md`.
2. **Host:** `deployment/hostinger/README.md` describes a managed Node.js deployment; `.env.production.example` lists every setting by name. In production set `APP_ENV=production`, `DATA_MODE=insforge`, `AUTH_PROVIDER=insforge` and an `https` `APP_ORIGIN`.
3. **Check:** `node deployment/hostinger/smoke-test.mjs https://your-domain --expect-mode insforge`.

Secrets (`INSFORGE_SERVER_KEY`, `GUEST_COOKIE_SECRET`, `CSRF_SECRET`, `TRAKT_GATEWAY_TOKEN`) belong only in the host's protected environment settings. None of them is ever sent to the browser.

## Architecture in brief

- **Ranking:** a hybrid of content similarity (TF-IDF over genres/tags), popularity and personalisation from the visitor's ratings and feedback, implemented in TypeScript to match the Python reference (parity fixture in `tests/fixtures`). Every recommendation carries a plain-language reason.
- **Data plane:** the browser talks only to the Next.js server. The server calls PostgreSQL through `SECURITY DEFINER` RPC functions that are not executable by `anon` or `authenticated` roles; tables have row-level security on.
- **Identity:** signed guest cookies for anonymous visitors, Google OAuth and email-code sign-in through InsForge, guest-to-user history merge, CSRF tokens and same-origin checks, rate limits, role-based admin with audit log.
- **Artwork:** posters and banners are fetched by the server through the Trakt gateway, cached on disk and served from `/api/artwork/...`; browsers never contact Trakt. Original illustrations are the fallback.
- **Release feed:** recent releases come from Wikidata (CC0) with optional, licence-verified Wikimedia Commons photos.
- **PWA:** web manifest, offline page, service worker that never caches private API responses, and an in-app *Download Web App Now* button using the browser's install prompt (with step-by-step help where no prompt exists, e.g. iOS Safari).

## Data, licences and credits

See `NOTICE.md`. MovieLens (GroupLens) is used for research and education and is not redistributed here. Trakt data is subject to the Trakt API Use Policy (Standard access, server-side image caching, no mirroring). The project is not endorsed by GroupLens, Trakt or TMDB.

## Hosted-service continuity

InsForge has announced the wind-down of its hosted service. `docs/MIGRATION_AND_EXPORT.md` explains how to export your database, what is portable (everything in `backend/`), and how to move to any PostgreSQL host.
