# Export and migration plan (hosted-service wind-down)

InsForge has announced that its hosted service is closing: free hosted projects are scheduled to stop on **7 December 2026** and paid hosted projects on **31 March 2027** (as notified to the project owner; confirm the dates in your own account notice). A project on the free plan should therefore be treated as temporary. Nothing in CineMatch AI depends on InsForge-specific features beyond three adapters, and all of the data and logic is portable.

## 1. Export before shutdown

```bash
npx -y @insforge/cli backups create --name before-shutdown --wait     # recoverable checkpoint on InsForge
npx -y @insforge/cli backups latest                                     # prints a download link for the dump
npx -y @insforge/cli db export --format sql --include-functions --include-sequences -o cinematch-full.sql
npx -y @insforge/cli db export --format json -o cinematch-data.json
npx -y @insforge/cli config export                                      # auth settings (insforge.toml)
npx -y @insforge/cli secrets list                                       # names only; re-create values yourself
npx -y @insforge/cli functions code trakt-movies > trakt-movies.ts      # already in backend/edge-functions
```

User-owned rows (watchlists, ratings, history, feedback) are in the `public` tables; a signed-in visitor can also download their own copy from **Download my data (JSON)** on the account page (`/api/me/export`). Store exports privately: they contain personal data. Do not commit them.

## 2. What to move where

| Piece | Where it lives now | Portable target |
|---|---|---|
| Schema, RLS, `cm_*` functions | `backend/database/migrations/0001-0007` | Any PostgreSQL 15+ (Neon, Supabase, RDS, self-hosted). Needs the `pg_trgm` extension and `anon`/`authenticated` roles (create them `NOLOGIN` if absent) |
| Accounts and sessions | InsForge auth (`auth.users`) | Replace `apps/web-app/src/lib/auth/insforge-auth.ts` with another OIDC/email-code provider; user ids are UUIDs referenced by `user_id` columns |
| Server data access | `apps/web-app/src/lib/insforge/rest.ts` + `store/insforge-repo.ts` (REST -> `rpc/cm_*`) | Swap the transport for `pg`/PostgREST/Supabase client calling the same `cm_*` functions |
| Trakt gateway | `backend/edge-functions/trakt-movies.ts` (Deno, uses only `Deno.env`) | Deno Deploy, Cloudflare Workers, Supabase Edge Functions - or a Next.js route handler that calls Trakt directly with `TRAKT_CLIENT_ID` in the host's environment (removes the cloud hop) |
| Web app | Any Node 24 host | Hostinger Node.js, a VPS (`next start` behind a reverse proxy), or any container host |

## 3. Cut-over checklist

1. Provision the new PostgreSQL; apply the migrations; restore `cinematch-full.sql` data (or re-seed with `docs/DATA_SETUP.md` and import user rows).
2. Switch the data/auth adapters, set the new environment variables, run `node deployment/hostinger/smoke-test.mjs https://your-domain --expect-mode insforge` (rename the mode label if you changed it).
3. Rotate every secret that touched the old project (`GUEST_COOKIE_SECRET`, `CSRF_SECRET`, gateway token) - rotating the first two signs guests out once.
4. Keep the old project read-only until the new one has served real traffic for a few days, then delete it.

## 4. Local fallback

`DATA_MODE=dev-fixture` (SQLite, no cloud) is a complete offline demo and test mode for development. It is intentionally refused when `APP_ENV=production`.
