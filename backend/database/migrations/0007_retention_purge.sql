-- CineMatch AI migration 0007: data-retention purge and privacy export (server functions)
-- STATUS: applied to the CineMatch AI InsForge project on 2026-11-26 as version 20261126100007. Server-key RPC execution and table RLS were verified there.
-- Additive: two functions, no table changes. cm_purge_expired deletes only rows that are past a retention window the CALLER names:
--   * guest profiles idle for more than p_guest_idle_days (their events, watchlist, ratings, feedback and watched rows
--     follow by ON DELETE CASCADE; feedback_ops has no foreign key on the subject, so it is deleted explicitly);
--   * sessions expired or revoked more than p_session_grace_days ago;
--   * rate-limit windows older than p_rate_limit_seconds.
-- Signed-in users' data, roles and audit logs are never touched. p_now exists so tests can age data without sleeping.

create function public.cm_purge_expired(
  p_guest_idle_days integer, p_session_grace_days integer, p_rate_limit_seconds integer, p_now timestamptz default now()
) returns jsonb language plpgsql as $$
declare g bigint; s bigint; r bigint;
begin
  if p_guest_idle_days < 30 or p_session_grace_days < 1 or p_rate_limit_seconds < 60 then
    raise exception 'retention_window_too_short' using errcode = '22023';
  end if;
  delete from public.feedback_ops
    where subject in (select 'g:' || guest_id::text from public.guest_profiles where last_seen < p_now - make_interval(days => p_guest_idle_days));
  delete from public.guest_profiles where last_seen < p_now - make_interval(days => p_guest_idle_days);
  get diagnostics g = row_count;
  delete from public.app_sessions
    where expires_at < p_now - make_interval(days => p_session_grace_days)
       or revoked_at < p_now - make_interval(days => p_session_grace_days);
  get diagnostics s = row_count;
  delete from public.rate_limits where window_start < p_now - make_interval(secs => p_rate_limit_seconds);
  get diagnostics r = row_count;
  return jsonb_build_object('guests', g, 'sessions', s, 'rate_limits', r);
end $$;

alter function public.cm_purge_expired(integer, integer, integer, timestamptz) security definer set search_path = public, pg_temp;
revoke all on function public.cm_purge_expired(integer, integer, integer, timestamptz) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function public.cm_purge_expired(integer, integer, integer, timestamptz) from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke all on function public.cm_purge_expired(integer, integer, integer, timestamptz) from authenticated; end if;
end $$;

-- Privacy export: everything the app stores for one subject, keyed by MovieLens id and Unix seconds exactly like the local reference.
create function public.cm_export_subject(p_subject text) returns jsonb language plpgsql stable as $$
declare uid uuid; gid uuid;
begin
  perform public.cm_check_subject(p_subject);
  uid := public.cm_uid(p_subject); gid := public.cm_gid(p_subject);
  return jsonb_build_object(
    'events', coalesce((select jsonb_agg(to_jsonb(x) - 'id' order by x.occurred_at, x.id) from (
        select e.id, m.movielens_id as movie_id, e.event_type, e.value, e.surface, public.cm_epoch(e.occurred_at) as occurred_at
        from public.user_events e join public.movies m on m.tmdb_id = e.tmdb_id
        where e.user_id = uid or e.guest_id = gid) x), '[]'::jsonb),
    'watchlist', coalesce((select jsonb_agg(to_jsonb(x) order by x.added_at, x.movie_id) from (
        select m.movielens_id as movie_id, public.cm_epoch(w.added_at) as added_at from public.watchlist_items w join public.movies m on m.tmdb_id = w.tmdb_id
        where w.user_id = uid or w.guest_id = gid) x), '[]'::jsonb),
    'ratings', coalesce((select jsonb_agg(x order by x.movie_id) from (
        select m.movielens_id as movie_id, r.rating::float8 as rating, public.cm_epoch(r.updated_at) as updated_at from public.movie_ratings r join public.movies m on m.tmdb_id = r.tmdb_id
        where r.user_id = uid or r.guest_id = gid) x), '[]'::jsonb),
    'feedback', coalesce((select jsonb_agg(x order by x.movie_id) from (
        select m.movielens_id as movie_id, f.state, public.cm_epoch(f.updated_at) as updated_at from public.movie_feedback f join public.movies m on m.tmdb_id = f.tmdb_id
        where f.user_id = uid or f.guest_id = gid) x), '[]'::jsonb),
    'watched', coalesce((select jsonb_agg(x order by x.watched_at, x.movie_id) from (
        select m.movielens_id as movie_id, public.cm_epoch(w.watched_at) as watched_at from public.watched_movies w join public.movies m on m.tmdb_id = w.tmdb_id
        where w.user_id = uid or w.guest_id = gid) x), '[]'::jsonb));
end $$;

alter function public.cm_export_subject(text) security definer set search_path = public, pg_temp;
revoke all on function public.cm_export_subject(text) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function public.cm_export_subject(text) from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke all on function public.cm_export_subject(text) from authenticated; end if;
end $$;
