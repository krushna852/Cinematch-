# InsForge Migration Verification Checklist

Purpose: the exact, ordered procedure for the first live run of migrations 0001-0007 and the adapter, on an **isolated development target only**. Nothing here has been performed. Every step that touches the cloud needs the owner's explicit go-ahead for that step.

## 0. Preconditions (all must be true before step 1)

| # | Condition | Evidence to record |
|---|---|---|
| P1 | The owner has approved ONE isolation option after seeing its cost: a backend branch of the existing project (`branch create <name> --mode schema-only`) or a separate dev project | the owner's message, the option chosen, the stated cost |
| P2 | The target's project id, organisation, region and environment were read back and are **not** `4150f68c-7e53-40ac-b523-6e1778a213b9` (the production-candidate) | project id printed by an authenticated read-only call |
| P3 | `.insforge/project.json` and `apps/web-app/.env.local` point at the dev target, not the production-candidate (both are git-ignored) | project id only; never a key |
| P4 | A rollback exists: for a branch, discard the branch; for a dev project, delete it (owner decision) | written down before step 1 |
| P5 | The app runs with `APP_ENV=development` or `test`, never `production` | env listing without secret values |

If any precondition fails: stop. Do not "just try it" against the production-candidate.

## 1. Read-only capability check (no mutation)

Record each result as DOCUMENTED (from docs/types) or CLOUD VERIFIED (observed on the target), never mixed.

1. Account, organisation, project id, region, plan and whether branching is allowed on this plan.
2. SDK/backend version (the app was type-checked offline against `@insforge/sdk` 1.5.2 and `@insforge/shared-schemas` 1.2.1; compare with what the backend reports).
3. Auth settings: email OTP enabled, signup allowed, Google OAuth configured, allowed redirect URLs (must contain `<APP_ORIGIN>/api/auth/oauth/callback` for the dev origin only).
4. Role model: which database role the **server API key** maps to, and whether that role bypasses RLS. This settles ADR-005.
5. Whether `auth.users` is the table name and `auth.uid()` the RLS helper (migration 0004 assumes both).
6. Whether the `public` schema is exposed to the data API (PostgREST) and whether `rpc` calls reach functions in it.

## 2. Apply migrations (dev target only)

Apply in order and stop at the first error. After each file, run the check beside it.

| File | Apply | Verify |
|---|---|---|
| 0001_core_catalogue | create `pg_trgm` extension, 9 catalogue tables | extension present; `\d public.movies` shows `tmdb_id` PK and `movielens_id` unique |
| 0002_user_data | profile, guest, session, event, list tables | partial unique indexes exist; one-owner CHECK constraints present |
| 0003_ml_and_ops | model, evaluation, audit, roles, sync tables | `audit_logs` has `before/after` (0005 writes `after`) |
| 0004_rls | RLS on every table, owner policies, audit append-only revoke | `relrowsecurity` true on every `public` table |
| 0005_server_data_plane | 3 admin tables, `watched_at` column, ~50 `cm_*` functions | every `cm_*` function is `SECURITY DEFINER` with `search_path` set; EXECUTE revoked from `anon`/`authenticated`/`public` |

Do **not** run 0005's `alter table ... add column watched_at` twice; the migration is forward-only (no down file). Rollback = discard the target.

## 3. Assumptions to settle (each maps to a stubbed assumption in the PGlite tests)

| Stub in PGlite tests | Live check | Pass criterion | If it fails |
|---|---|---|---|
| `auth.users(id uuid)` exists | `select id from auth.users limit 0` via SQL | succeeds | FK targets in 0002/0003 must change |
| `auth.uid()` reads the JWT subject | call as an authenticated test user | returns that user's uuid | rewrite 0004 policies for the real helper |
| server key can execute `cm_*` | `rpc('cm_stats')` with the admin client | returns counts | grant EXECUTE to the server role (never to anon/authenticated) |
| anon/authenticated cannot execute `cm_*` | `rpc('cm_stats')` with the anon key | permission error | revoke harder; this would be a security defect |
| client roles cannot read server-only tables | select `app_sessions`, `audit_logs`, `admin_roles` with the anon key | zero rows or denied | fix RLS before anything else |
| `audit_logs` append-only for client roles | update/delete as an authenticated user | denied | tighten grants |
| movie ids translate | seed 3 movies with `movielens_id`, call `cm_tmdb` through `cm_watchlist_add` | row appears; unknown id returns `movie_not_found` | see "ID space" below |

## 4. Run the shared contract against the dev target

The contract suite (`src/test/repo-contract.ts`, 21 cases) already passes on the local SQLite reference and on the adapter over PGlite. Add a third runner that builds the adapter with the real admin client against the dev target (a test-only file, skipped unless an explicit `INSFORGE_LIVE_TESTS=1` plus dev-target credentials are present). Expect the same 21 cases to pass. Any difference is a defect in 0005 or the adapter, not a reason to relax the contract.

Record, separately: the result of this run (CLOUD VERIFIED on `<target id>`), total cases, failures.

## 5. Auth flows on the dev target

Only after sections 1-4 pass and the redirect URL is configured for the dev origin:

1. Email OTP: request a code for an address the owner controls (the owner types the code; it is never pasted into chat). Verify: session cookie issued, guest history merged, audit row `auth.login`.
2. Google: complete the PKCE flow in a browser with the owner's account. Verify the callback accepts `insforge_code`, the flow cookie is spent, and a replayed callback fails.
3. Confirm what InsForge does for the **same email via OTP and Google** (linked or separate users). This is the account-linking question and is unverified.
4. Wrong code three times: confirm the provider invalidates the code (documented, unverified).
5. Sign out everywhere; confirm every session of the user is revoked in `app_sessions`.

## 6. Known gaps to settle or accept (found during review, not yet resolved)

- **ID space.** Events, lists, ratings and feedback reference `movies(tmdb_id)`. The app identifies films by MovieLens id and the adapter translates through `movies.movielens_id`. `movies.tmdb_id` is the primary key and NOT NULL, so a film without a TMDB link (a few rows in MovieLens `links.csv`) cannot be stored and produces `movie_not_found`. Decision needed: load only linked films, or change the key to a surrogate id in a new migration.
- **Catalogue source.** The app serves films from MovieLens-derived files, not from the database. The `movies` table must be loaded (MovieLens fields only; no TMDB API content) before the adapter can accept any event. A loader script does not exist yet.
- **Retries.** The data client is created with `retryCount: 0` (SDK default is 3) so non-idempotent RPCs such as the rate limiter are never replayed. Confirm no call needs retries.
- **Rate limiter cost.** Every API call writes a row through `cm_rate_hit`. Measure latency on the dev target before accepting this on the free tier; consider an in-memory limiter per instance plus the database limiter only for sign-in.
- **Retention.** No scheduled purge exists for `rate_limits`, `recommendation_logs` or old events.
- **Dependency.** `@insforge/sdk` is not installed: its transitive `@insforge/shared-schemas` depends on zod 3.25.76, which `npm audit` reports with a high-severity advisory and no fix in the zod 3 line. The owner must decide between accepting that advisory (low practical exposure, since the app does not feed attacker-sized collections to the SDK's schemas), waiting for an upstream release, or using only the REST endpoints directly.

## 7. Exit criteria for "cloud verified"

All of: section 3 table all pass; section 4 passes on the target; section 5 items 1, 2 and 5 pass with the owner present; the production-candidate project was not contacted (the audit trail of commands shows only the dev target id). Until then the status vocabulary stays **IMPLEMENTED / LOCALLY TESTED** and the word "integrated" is not used.


---

## Session 5 amendments (apply on top of the sections above)

- **Migrations are 0001-0007.** After 0005 apply 0006 (`release_year`) and 0007 (`cm_purge_expired`, `cm_export_subject`). Expected function count rises accordingly; re-run `db functions` and confirm every `cm_*` is not executable by `anon`/`authenticated` (0007 revokes its own two explicitly; the loop at the end of 0005 does not cover later migrations).
- **No SDK.** The adapter and auth now use `lib/insforge/rest.ts` (ADR-036). Replace "retryCount 0" checks with: the REST client never retries; confirm no call needs retries. Section 6 (SDK dependency) is closed: nothing to install.
- **First real checks for the REST client** (all unknown until a live target exists): the server key is accepted as `Authorization: Bearer`; `POST /api/database/rpc/cm_stats` returns JSON (a scalar RPC result must arrive as JSON, e.g. `true`, not wrapped); a failing RPC returns an error body whose message contains the `RAISE EXCEPTION` text (the adapter classifies `movie_not_found`, `invalid_subject`, `last_super_admin` by substring); the OTP endpoint answers 202; `POST /api/auth/sessions?client_type=server` returns `{user, accessToken, refreshToken}`; the OAuth start returns `{authUrl}` and the callback carries `insforge_code`.
- **Catalogue import before the contract.** The contract's movies (MovieLens 1..12) must exist with their TMDB ids; load the real catalogue with the importer (see `deployment/hostinger/Runbooks.md`, section A) or keep the contract's own fixture rows, but do not mix both in one run.
- **Run the importer's guard test mentally**: `INSFORGE_IMPORT_APPROVED_PROJECT_ID` must equal `--project-id`, and neither may be the production-candidate id.
- **Run `purgeExpired` and `exportSubject` in the contract** (they are in `repo-contract.ts`, so the existing runners cover them).
- **Free projects pause after a week idle.** If the first call fails with 502/timeout, wait and retry once before diagnosing.
- **Google redirect:** `allowedRedirectUrls` is empty today; adding the dev callback is a settings write on the dev target only.
