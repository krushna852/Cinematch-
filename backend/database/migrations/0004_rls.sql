-- CineMatch AI migration 0004: row level security (defence in depth)
-- STATUS: applied to the CineMatch AI InsForge project on 2026-11-26 as version 20261126100004. Server-key RPC execution and table RLS were verified there.
-- Per-user policies use auth.uid(); they exist but were not exercised with end-user JWTs. Application writes go through the server key (ADR-005).
-- Application writes go through the Next.js server with the server key; policies below protect against direct anon/authenticated access.

-- ---- public catalogue: readable by everyone, writable only by the server key ----
alter table public.movies                enable row level security;
alter table public.genres                enable row level security;
alter table public.movie_genres          enable row level security;
alter table public.languages             enable row level security;
alter table public.movie_images          enable row level security;
alter table public.movie_videos          enable row level security;
alter table public.watch_providers       enable row level security;
alter table public.movie_watch_providers enable row level security;
alter table public.poster_health_checks  enable row level security;

create policy movies_read_active on public.movies for select using (is_active);
create policy genres_read on public.genres for select using (true);
create policy movie_genres_read on public.movie_genres for select using (true);
create policy languages_read on public.languages for select using (true);
create policy movie_images_read on public.movie_images for select using (true);
create policy movie_videos_read on public.movie_videos for select using (true);
create policy watch_providers_read on public.watch_providers for select using (true);
create policy movie_watch_providers_read on public.movie_watch_providers for select using (true);
-- poster_health_checks: no policy = no access for anon/authenticated (admin server only)

-- ---- user-owned tables: owner may read/update/delete their own rows; inserts come from the server ----
alter table public.user_profiles           enable row level security;
alter table public.user_events             enable row level security;
alter table public.watchlist_items         enable row level security;
alter table public.movie_ratings           enable row level security;
alter table public.watched_movies          enable row level security;
alter table public.movie_feedback          enable row level security;
alter table public.recommendation_profiles enable row level security;
alter table public.recommendation_logs     enable row level security;
alter table public.identity_merges         enable row level security;
alter table public.deletion_requests       enable row level security;

create policy user_profiles_owner_select on public.user_profiles for select using (user_id = auth.uid());
create policy user_profiles_owner_update on public.user_profiles for update using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy user_events_owner_select on public.user_events for select using (user_id = auth.uid());
create policy watchlist_owner_select on public.watchlist_items for select using (user_id = auth.uid());
create policy watchlist_owner_delete on public.watchlist_items for delete using (user_id = auth.uid());
create policy ratings_owner_select on public.movie_ratings for select using (user_id = auth.uid());
create policy ratings_owner_delete on public.movie_ratings for delete using (user_id = auth.uid());
create policy watched_owner_select on public.watched_movies for select using (user_id = auth.uid());
create policy watched_owner_delete on public.watched_movies for delete using (user_id = auth.uid());
create policy feedback_owner_select on public.movie_feedback for select using (user_id = auth.uid());
create policy feedback_owner_delete on public.movie_feedback for delete using (user_id = auth.uid());
create policy merges_owner_select on public.identity_merges for select using (user_id = auth.uid());
create policy deletion_owner_select on public.deletion_requests for select using (user_id = auth.uid());
create policy deletion_owner_insert on public.deletion_requests for insert with check (user_id = auth.uid() and status = 'pending');
-- recommendation_profiles / recommendation_logs: no client policies (server only)

-- ---- server-only tables: RLS on, no policies => denied to anon/authenticated ----
alter table public.guest_profiles  enable row level security;
alter table public.app_sessions    enable row level security;
alter table public.rate_limits     enable row level security;
alter table public.model_versions  enable row level security;
alter table public.movie_similarities enable row level security;
alter table public.evaluation_runs enable row level security;
alter table public.admin_roles     enable row level security;
alter table public.audit_logs      enable row level security;
alter table public.sync_jobs       enable row level security;
alter table public.sync_job_items  enable row level security;

-- Public read of the active model's neighbours (powers "Similar movies").
create policy similarities_read_active on public.movie_similarities for select
  using (exists (select 1 from public.model_versions mv where mv.id = model_version_id and mv.status = 'active'));

-- ---- audit log is append-only, even for privileged roles that honour grants ----
revoke update, delete, truncate on public.audit_logs from anon, authenticated;
