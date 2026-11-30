# Backend setup (InsForge)

The app's production backend is an InsForge project (PostgreSQL, authentication, edge functions). Everything it needs is in this repository, so you can bring up your **own** project; no credentials from the original owner are involved.

> InsForge has announced that its hosted service is winding down (see `MIGRATION_AND_EXPORT.md`). The SQL and the gateway function are plain PostgreSQL and Deno/TypeScript, so they run elsewhere; plan the move before your project's shutdown date.

## 1. Create and link a project

```bash
npx -y @insforge/cli login
npx -y @insforge/cli create          # or: npx -y @insforge/cli link   (to reuse an existing project)
npx -y @insforge/cli current         # confirm the project id and host before changing anything
```

Always run the CLI as `npx -y @insforge/cli ...`. The link is stored in `.insforge/project.json` (git-ignored; it contains an admin key - never share or commit it).

## 2. Apply the database migrations

```bash
node scripts/insforge-apply.mjs migrations --project-id <id from `current`>
```

This applies `backend/database/migrations/0001`-`0007` in order, through temporary timestamped copies (the CLI's naming rule), skips anything already applied, and refuses to run if the linked project is not the one you named.

What they create: catalogue tables, per-user and per-guest data (watchlist, ratings, watched, feedback, events), model/ops tables, row-level security on every table, `SECURITY DEFINER` data-plane functions (`cm_*`) that only the server key can execute, release-year column, and a retention-purge function.

Verify:

```bash
npx -y @insforge/cli db migrations list
npx -y @insforge/cli db query "select relname, relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and relkind='r' order by 1"
```

Every table should report `relrowsecurity = true`.

## 3. Seed the catalogue

Build the import files from MovieLens (`DATA_SETUP.md`), then:

```bash
node scripts/insforge-apply.mjs seed --project-id <id>
```

Chunks are checksum-verified, idempotent upserts; an interrupted run resumes from `seed-checkpoint.json`.

## 4. Authentication

- Email-code and Google sign-in are provided by InsForge; the app talks to them from the server only.
- Add your production callback to the allowed redirect list, for example in `insforge.toml` (`npx -y @insforge/cli config export`, edit, `config plan`, `config apply`):
  ```toml
  [auth]
  allowed_redirect_urls = ["https://your-domain/api/auth/oauth/callback"]
  ```
- InsForge sends email codes from its default sender unless you configure SMTP under `[auth.smtp]`.
- First administrator: sign in once with your own account, find your user id (`npx -y @insforge/cli db query "select id, email from auth.users"`), then grant the role as the project owner. The app deliberately has no public route for this:
  ```bash
  npx -y @insforge/cli db query "insert into public.admin_roles (user_id, role) values ('<your-user-id>', 'super_admin') on conflict do nothing"
  ```

## 5. The Trakt gateway (optional, for posters/banners/trending)

```bash
npx -y @insforge/cli secrets add TRAKT_CLIENT_ID <your Trakt API client id>
npx -y @insforge/cli secrets add CINEMATCH_GATEWAY_TOKEN <long random string>
npx -y @insforge/cli functions deploy trakt-movies --file backend/edge-functions/trakt-movies.ts
```

Then set `TRAKT_GATEWAY_URL=<base>/functions/trakt-movies` and `TRAKT_GATEWAY_TOKEN=<same random string>` in the web app's environment. Create a Trakt API app at https://trakt.tv/oauth/applications and follow the [Trakt API Use Policy](https://developer.trakt.tv/docs/api-use-policy): as read on 26 Nov 2026, free Standard access permits public discovery features, requires images to be cached server-side (this app does that; browsers never contact Trakt's CDN), forbids mirroring or redistributing Trakt data, deletes apps unused for 30 days, and requires the notice "CineMatch AI uses Trakt but is not endorsed or certified by Trakt" on a credits/About page (already on `/credits`). Without the gateway the app works and shows original illustrations.

Gateway behaviour: requires the `x-cinematch-token` header (constant-time compare), validates every parameter, only fetches images from Trakt's image host, caps image size and timeouts, and never returns the Trakt key.

## 6. Application environment

Copy the values into the web app's environment (`deployment/hostinger/.env.production.example` lists every name). The admin key `INSFORGE_SERVER_KEY` is server-only. `GET /api/health` should then report `"mode":"insforge"` with `store: insforge (probed)`.
