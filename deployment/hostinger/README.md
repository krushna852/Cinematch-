# Hosting on Hostinger (Node.js Web App)

Hostinger Node.js Web Apps (Business and Cloud plans; Node 18/20/22/**24**) build the app themselves from an uploaded archive or a Git repository. Use the recommended path below; the complete click-by-click guide is generated with the archive (`README-DEPLOY.md`).

## Recommended: upload a flat project archive

```bash
node scripts/package-release.mjs --only deploy --out release-archives
```

This writes `release-archives/CineMatch_AI_Hostinger_Deploy.zip`: the web app as a flat Next.js project (`package.json` + `package-lock.json` + `src` + `public`), with no tests, no `node_modules`, no secrets and none of the MovieLens-derived catalogue files. Upload it in hPanel: *Websites -> Create site -> Web App -> Upload your files*, then follow `README-DEPLOY.md` inside the archive (framework Next.js, Node 24.x, build `npm run build`, environment variables from `.env.production.example`).

## Alternative: deploy this monorepo as-is

Upload the whole source archive (or import it from your own private Git repository) and set: Root directory `./`, build command `npm run build`, output directory `apps/web-app/.next`, Node 24.x, package manager npm. The app lives in `apps/web-app` inside an npm workspace; whether a given plan accepts a workspace build is worth confirming with a first test deployment.

## Whichever you choose

- **Catalogue files:** the app serves films from `movies.json`, `tfidf-csr.json` and `neighbours.json` (built locally with `scripts/setup-catalogue.py`; see `docs/DATA_SETUP.md`). Put them in a folder outside the deployed build, for example `/home/<user>/cinematch-data/catalog`, and set `DEV_CATALOG_DIR` to its absolute path.
- **Environment:** every variable is listed by name in `.env.production.example`. Set them in Hostinger's protected *Environment Variables*, never in a file. The app refuses to start in production with local-fixture data or mock sign-in.
- **Backend:** `docs/BACKEND_SETUP.md` (migrations, catalogue seed, sign-in redirect URL, Trakt gateway).
- **Check the result:** `node deployment/hostinger/smoke-test.mjs https://your-domain --expect-mode insforge` runs read-only checks (health, headers, CSRF refusal, admin refusal, search, PWA assets, service worker). Then test sign-in, watchlist and app installation by hand.
- **VPS instead of managed hosting:** build with Node 24 (`npm ci && npm run build`), run `node apps/web-app/.next/standalone/apps/web-app/server.js` (after copying `.next/static` and `public` beside it - `deployment/hostinger/package-standalone.mjs` does this) behind a TLS reverse proxy.
- **Rollback:** Hostinger keeps two earlier successful builds (*Deployments* -> instant rollback). Database migrations are forward-only: back up first.
