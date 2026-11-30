# Deploying CineMatch AI on Hostinger (Node.js Web App)

This archive is the web application as a flat Next.js project, ready to upload to a **Hostinger Node.js Web App**. Hostinger installs the dependencies and builds it; there is no Windows binary or `node_modules` inside.

> **Status of this archive:** prepared and checked for structure, a clean install and a production build. It becomes "deployed" only after you complete the steps below on your own Hostinger account and domain.

## What you need

- A Hostinger **Business** web-hosting plan or a **Cloud** plan (Node.js Web Apps are not available on single/premium shared plans).
- A domain or subdomain with HTTPS. (Hostinger's temporary `hostingersite.com` address also works for a first test.)
- A backend: an InsForge project set up as in `docs/BACKEND_SETUP.md` of the source archive (migrations applied, catalogue seeded), or your own PostgreSQL migrated per `docs/MIGRATION_AND_EXPORT.md`.
- The three catalogue files `movies.json`, `tfidf-csr.json`, `neighbours.json`. They are built from MovieLens, which may not be redistributed, so they are **not** in this archive. Build them with `python scripts/setup-catalogue.py` from the source archive (`docs/DATA_SETUP.md`), or use the private copy you were given.

## Steps

1. **Create the app.** hPanel -> *Websites* -> *Create site* -> *Web App* -> choose the domain -> **Upload your files** -> upload this ZIP.
2. **Build settings** (Hostinger usually detects them from the project):
   - Framework preset: **Next.js** - Node version: **24.x** - Package manager: **npm** (it reads `package-lock.json`)
   - Root directory: `./` - Build command: `npm run build`
   - If the first deployment builds but does not start, set the entry file to `.next/standalone/server.js`.
3. **Environment variables** (step 3 of the same wizard, or *Environment Variables* later). Use every name in `.env.production.example`; the essentials are:
   `APP_ENV=production`, `APP_ORIGIN=https://your-domain`, `DATA_MODE=insforge`, `AUTH_PROVIDER=insforge`, `INSFORGE_BASE_URL`, `INSFORGE_ANON_KEY`, `INSFORGE_SERVER_KEY`, `GUEST_COOKIE_SECRET`, `CSRF_SECRET`, `DEV_CATALOG_DIR`, and optionally `TRAKT_GATEWAY_URL`, `TRAKT_GATEWAY_TOKEN`, `ARTWORK_CACHE_DIR`.
   Generate the two secrets with `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` (different values). Never put real values in a file.
4. **Upload the catalogue files** with File Manager to a folder that deployments do not overwrite, for example `/home/<user>/cinematch-data/catalog/`, and set `DEV_CATALOG_DIR` to that absolute path (`ARTWORK_CACHE_DIR` likewise, e.g. `/home/<user>/cinematch-data/artwork`). Files under the deployment's own build folder are replaced on every deploy.
5. **Deploy**, then open `https://your-domain/api/health`. It must report `"mode":"insforge"`, `catalogue: ok` and `store: insforge (probed)`.
6. **Allow sign-in on your domain.** In InsForge add `https://your-domain/api/auth/oauth/callback` to `allowed_redirect_urls` (`npx -y @insforge/cli config export`, edit `insforge.toml`, then `config plan` and `config apply`).
7. **Verify** (needs the source archive or this repository's `deployment/hostinger/smoke-test.mjs`):
   `node deployment/hostinger/smoke-test.mjs https://your-domain --expect-mode insforge`
   then check by hand: email-code sign-in, Google sign-in, add to watchlist, recommendations, poster/banner images, the **Download Web App Now** button, and installing the app from the browser.

## Notes

- HTTPS is required for the install prompt and the service worker. The app sends HSTS for two years including subdomains, so try a throw-away subdomain first if the parent domain also serves other sites.
- Rollback: Hostinger keeps the live build plus up to two earlier successful builds; use *Deployments* -> instant rollback. Database migrations are forward-only; take a backup (`npx -y @insforge/cli backups create`) before changing the schema.
- Posters, banners and trending need the optional Trakt gateway and are subject to the Trakt API Use Policy (free Standard access allows public discovery features; images must be cached server-side, which the app does; the required non-endorsement notice is on `/credits`). Without the gateway the site works and shows original illustrations.
- InsForge's hosted service is being wound down (see `NOTICE.md`/`MIGRATION_AND_EXPORT.md` in the source archive). Plan your database move before your project's shutdown date.
- Credits and licences: `NOTICE.md`.
