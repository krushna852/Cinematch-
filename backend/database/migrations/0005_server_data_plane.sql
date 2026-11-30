-- CineMatch AI migration 0005: server data plane (additive; edits nothing in 0001-0004)
-- STATUS: applied to the CineMatch AI InsForge project on 2026-11-26 as version 20261126100005. Server-key RPC execution and table RLS were verified there.
-- Why: the application keys user data by "subject" strings ('u:<uuid>' or 'g:<uuid>') and MovieLens ids, while the schema uses
-- user_id XOR guest_id and tmdb_id. The InsForge SDK documents no upsert or transaction, so every server-side operation is a
-- SECURITY DEFINER function that does the owner mapping, the movie-id translation and the atomic work in one place.
-- Execution is revoked from anon/authenticated/public: only the server key (privileged role) may call them.
-- Verified on InsForge: the server API key can execute these functions; anon/authenticated cannot.

-- ---- tables used by the session-3 admin modules (previously only in the local store) ----
create table public.feature_flags (
  key        text primary key check (key ~ '^[a-z][a-z0-9_]{1,63}$'),
  enabled    boolean not null,
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
create table public.app_settings (
  key        text primary key check (key ~ '^[a-z][a-z0-9_]{1,63}$'),
  value      text not null check (length(value) <= 2000),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
-- Privacy requests store only a one-way hash of the subject (never the identifier).
create table public.privacy_requests (
  id           bigint generated always as identity primary key,
  subject_hash text not null check (length(subject_hash) between 8 and 64),
  kind         text not null check (kind in ('export','clear_history','admin_erasure')),
  status       text not null default 'completed' check (status in ('completed')),
  requested_by text not null,
  created_at   timestamptz not null default now()
);
create index privacy_requests_created_idx on public.privacy_requests (created_at);
alter table public.feature_flags     enable row level security;
alter table public.app_settings      enable row level security;
alter table public.privacy_requests  enable row level security;
-- no policies: denied to anon/authenticated; the server reaches them through the functions below.

-- Latest client-supplied operation time per (subject, kind, movie): feedback, watchlist, watched and rating writes. Makes them order-independent: a request that
-- arrives late with an older time is ignored. Server-only (RLS on, no policy).
create table public.feedback_ops (
  subject text not null check (subject ~ '^[ug]:[0-9a-fA-F-]{36}$'),
  kind    text not null default 'feedback' check (kind in ('feedback','watchlist','watched','rating')),
  tmdb_id integer not null references public.movies (tmdb_id) on delete cascade,
  op_ts   bigint not null,
  primary key (subject, kind, tmdb_id)
);
alter table public.feedback_ops enable row level security;

-- the local store records when something was watched with second precision; keep that
alter table public.watched_movies add column watched_at timestamptz not null default now();

-- ---- helpers ----
create function public.cm_check_subject(p_subject text) returns void language plpgsql immutable as $$
begin
  if p_subject is null or p_subject !~ '^[ug]:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    raise exception 'invalid_subject' using errcode = '22023';
  end if;
end $$;
create function public.cm_uid(p_subject text) returns uuid language sql immutable as
  $$ select case when left(p_subject, 2) = 'u:' then substr(p_subject, 3)::uuid end $$;
create function public.cm_gid(p_subject text) returns uuid language sql immutable as
  $$ select case when left(p_subject, 2) = 'g:' then substr(p_subject, 3)::uuid end $$;
create function public.cm_tmdb(p_ml integer) returns integer language plpgsql stable as $$
declare t integer;
begin
  select tmdb_id into t from public.movies where movielens_id = p_ml;
  if t is null then raise exception 'movie_not_found' using errcode = 'P0002'; end if;
  return t;
end $$;
create function public.cm_epoch(p timestamptz) returns bigint language sql immutable as $$ select extract(epoch from p)::bigint $$;
create function public.cm_ensure_guest(p_subject text) returns void language plpgsql as $$
begin
  perform public.cm_check_subject(p_subject);
  if left(p_subject, 2) = 'g:' then
    insert into public.guest_profiles (guest_id) values (public.cm_gid(p_subject))
    on conflict (guest_id) do update set last_seen = now();
  end if;
end $$;

-- ---- events ----
create function public.cm_record_event(p_subject text, p_ml integer, p_type text, p_value real, p_surface text, p_client uuid)
returns boolean language plpgsql as $$
declare n integer;
begin
  perform public.cm_ensure_guest(p_subject);
  insert into public.user_events (user_id, guest_id, tmdb_id, event_type, value, surface, client_event_id)
  values (public.cm_uid(p_subject), public.cm_gid(p_subject), public.cm_tmdb(p_ml), p_type, p_value, p_surface, p_client)
  on conflict ((coalesce(user_id, guest_id)), client_event_id) do nothing;
  get diagnostics n = row_count;
  return n = 1;
end $$;
create function public.cm_rank_events(p_subject text, p_limit integer) returns jsonb language plpgsql stable as $$
begin
  perform public.cm_check_subject(p_subject);
  return coalesce((select jsonb_agg(x) from (
    select m.movielens_id as movie_id, e.event_type, e.value, public.cm_epoch(e.occurred_at) as occurred_at
    from public.user_events e join public.movies m on m.tmdb_id = e.tmdb_id
    where e.user_id = public.cm_uid(p_subject) or e.guest_id = public.cm_gid(p_subject)
    order by e.occurred_at desc, e.id desc limit least(greatest(p_limit, 1), 1000)) x), '[]'::jsonb);
end $$;
create function public.cm_event_count(p_subject text) returns bigint language plpgsql stable as $$
begin
  perform public.cm_check_subject(p_subject);
  return (select count(*) from public.user_events where user_id = public.cm_uid(p_subject) or guest_id = public.cm_gid(p_subject));
end $$;

-- ---- lists, watchlist, watched, ratings, feedback ----
create function public.cm_hidden_ids(p_subject text) returns jsonb language plpgsql stable as $$
begin
  perform public.cm_check_subject(p_subject);
  return coalesce((select jsonb_agg(m.movielens_id order by m.movielens_id) from public.movie_feedback f join public.movies m on m.tmdb_id = f.tmdb_id
    where f.state = 'not_interested' and (f.user_id = public.cm_uid(p_subject) or f.guest_id = public.cm_gid(p_subject))), '[]'::jsonb);
end $$;
create function public.cm_watched_ids(p_subject text) returns jsonb language plpgsql stable as $$
begin
  perform public.cm_check_subject(p_subject);
  return coalesce((select jsonb_agg(m.movielens_id order by m.movielens_id) from public.watched_movies w join public.movies m on m.tmdb_id = w.tmdb_id
    where w.user_id = public.cm_uid(p_subject) or w.guest_id = public.cm_gid(p_subject)), '[]'::jsonb);
end $$;
create function public.cm_watched_list(p_subject text) returns jsonb language plpgsql stable as $$
begin
  perform public.cm_check_subject(p_subject);
  return coalesce((select jsonb_agg(x) from (select m.movielens_id as movie_id, public.cm_epoch(w.watched_at) as watched_at
    from public.watched_movies w join public.movies m on m.tmdb_id = w.tmdb_id
    where w.user_id = public.cm_uid(p_subject) or w.guest_id = public.cm_gid(p_subject) order by w.watched_at desc, w.id desc) x), '[]'::jsonb);
end $$;
create function public.cm_watched_mark(p_subject text, p_ml integer, p_op bigint default null) returns boolean language plpgsql as $$
begin
  perform public.cm_ensure_guest(p_subject);
  if not public.cm_op_accept(p_subject, public.cm_tmdb(p_ml), p_op, 'watched') then return false; end if;
  if public.cm_uid(p_subject) is not null then
    insert into public.watched_movies (user_id, tmdb_id) values (public.cm_uid(p_subject), public.cm_tmdb(p_ml)) on conflict (user_id, tmdb_id) where user_id is not null do nothing;
  else
    insert into public.watched_movies (guest_id, tmdb_id) values (public.cm_gid(p_subject), public.cm_tmdb(p_ml)) on conflict (guest_id, tmdb_id) where guest_id is not null do nothing;
  end if;
  return true;
end $$;
create function public.cm_watched_unmark(p_subject text, p_ml integer, p_op bigint default null) returns boolean language plpgsql as $$
declare t integer;
begin
  perform public.cm_check_subject(p_subject);
  select tmdb_id into t from public.movies where movielens_id = p_ml;
  if t is null then return true; end if; -- nothing can be stored for an unknown movie
  if not public.cm_op_accept(p_subject, t, p_op, 'watched') then return false; end if;
  delete from public.watched_movies where tmdb_id = t and (user_id = public.cm_uid(p_subject) or guest_id = public.cm_gid(p_subject));
  return true;
end $$;

create function public.cm_watchlist_list(p_subject text) returns jsonb language plpgsql stable as $$
begin
  perform public.cm_check_subject(p_subject);
  return coalesce((select jsonb_agg(x) from (select m.movielens_id as movie_id, public.cm_epoch(w.added_at) as added_at
    from public.watchlist_items w join public.movies m on m.tmdb_id = w.tmdb_id
    where w.user_id = public.cm_uid(p_subject) or w.guest_id = public.cm_gid(p_subject) order by w.added_at desc, w.id desc) x), '[]'::jsonb);
end $$;
create function public.cm_watchlist_add(p_subject text, p_ml integer, p_op bigint default null) returns boolean language plpgsql as $$
begin
  perform public.cm_ensure_guest(p_subject);
  if not public.cm_op_accept(p_subject, public.cm_tmdb(p_ml), p_op, 'watchlist') then return false; end if;
  if public.cm_uid(p_subject) is not null then
    insert into public.watchlist_items (user_id, tmdb_id) values (public.cm_uid(p_subject), public.cm_tmdb(p_ml)) on conflict (user_id, tmdb_id) where user_id is not null do nothing;
  else
    insert into public.watchlist_items (guest_id, tmdb_id) values (public.cm_gid(p_subject), public.cm_tmdb(p_ml)) on conflict (guest_id, tmdb_id) where guest_id is not null do nothing;
  end if;
  return true;
end $$;
create function public.cm_watchlist_remove(p_subject text, p_ml integer, p_op bigint default null) returns boolean language plpgsql as $$
declare t integer;
begin
  perform public.cm_check_subject(p_subject);
  select tmdb_id into t from public.movies where movielens_id = p_ml;
  if t is null then return true; end if;
  if not public.cm_op_accept(p_subject, t, p_op, 'watchlist') then return false; end if;
  delete from public.watchlist_items where tmdb_id = t and (user_id = public.cm_uid(p_subject) or guest_id = public.cm_gid(p_subject));
  return true;
end $$;
create function public.cm_watchlist_has(p_subject text, p_ml integer) returns boolean language plpgsql stable as $$
begin
  perform public.cm_check_subject(p_subject);
  return exists (select 1 from public.watchlist_items w join public.movies m on m.tmdb_id = w.tmdb_id
    where m.movielens_id = p_ml and (w.user_id = public.cm_uid(p_subject) or w.guest_id = public.cm_gid(p_subject)));
end $$;

create function public.cm_rating_set(p_subject text, p_ml integer, p_rating numeric, p_op bigint default null) returns boolean language plpgsql as $$
begin
  perform public.cm_ensure_guest(p_subject);
  if not public.cm_op_accept(p_subject, public.cm_tmdb(p_ml), p_op, 'rating') then return false; end if;
  if public.cm_uid(p_subject) is not null then
    insert into public.movie_ratings (user_id, tmdb_id, rating) values (public.cm_uid(p_subject), public.cm_tmdb(p_ml), p_rating)
    on conflict (user_id, tmdb_id) where user_id is not null do update set rating = excluded.rating, updated_at = now();
  else
    insert into public.movie_ratings (guest_id, tmdb_id, rating) values (public.cm_gid(p_subject), public.cm_tmdb(p_ml), p_rating)
    on conflict (guest_id, tmdb_id) where guest_id is not null do update set rating = excluded.rating, updated_at = now();
  end if;
  return true;
end $$;
create function public.cm_rating_delete(p_subject text, p_ml integer, p_op bigint default null) returns boolean language plpgsql as $$
declare t integer;
begin
  perform public.cm_check_subject(p_subject);
  select tmdb_id into t from public.movies where movielens_id = p_ml;
  if t is null then return true; end if;
  if not public.cm_op_accept(p_subject, t, p_op, 'rating') then return false; end if;
  delete from public.movie_ratings where tmdb_id = t and (user_id = public.cm_uid(p_subject) or guest_id = public.cm_gid(p_subject));
  return true;
end $$;
create function public.cm_rating_get(p_subject text, p_ml integer) returns numeric language plpgsql stable as $$
begin
  perform public.cm_check_subject(p_subject);
  return (select r.rating from public.movie_ratings r join public.movies m on m.tmdb_id = r.tmdb_id
    where m.movielens_id = p_ml and (r.user_id = public.cm_uid(p_subject) or r.guest_id = public.cm_gid(p_subject)));
end $$;
create function public.cm_ratings_list(p_subject text) returns jsonb language plpgsql stable as $$
begin
  perform public.cm_check_subject(p_subject);
  return coalesce((select jsonb_agg(x) from (select m.movielens_id as movie_id, r.rating::float8 as rating, public.cm_epoch(r.updated_at) as updated_at
    from public.movie_ratings r join public.movies m on m.tmdb_id = r.tmdb_id
    where r.user_id = public.cm_uid(p_subject) or r.guest_id = public.cm_gid(p_subject) order by r.updated_at desc, r.id desc) x), '[]'::jsonb);
end $$;

-- True when the operation is newer than the last one applied for this (subject, movie) or carries no time at all. One atomic upsert:
-- concurrent requests queue on the row lock, so exactly one ordering wins.
create function public.cm_op_accept(p_subject text, p_tmdb integer, p_op bigint, p_kind text default 'feedback') returns boolean language plpgsql as $$
declare n integer;
begin
  if p_op is null then return true; end if;
  insert into public.feedback_ops (subject, kind, tmdb_id, op_ts) values (p_subject, p_kind, p_tmdb, p_op)
  on conflict (subject, kind, tmdb_id) do update set op_ts = excluded.op_ts where public.feedback_ops.op_ts < excluded.op_ts;
  get diagnostics n = row_count;
  return n = 1;
end $$;
create function public.cm_feedback_set(p_subject text, p_ml integer, p_state text, p_op bigint default null) returns boolean language plpgsql as $$
declare t integer;
begin
  perform public.cm_ensure_guest(p_subject);
  t := public.cm_tmdb(p_ml);
  if not public.cm_op_accept(p_subject, t, p_op) then return false; end if;
  if public.cm_uid(p_subject) is not null then
    insert into public.movie_feedback (user_id, tmdb_id, state) values (public.cm_uid(p_subject), t, p_state)
    on conflict (user_id, tmdb_id) where user_id is not null do update set state = excluded.state, updated_at = now();
  else
    insert into public.movie_feedback (guest_id, tmdb_id, state) values (public.cm_gid(p_subject), t, p_state)
    on conflict (guest_id, tmdb_id) where guest_id is not null do update set state = excluded.state, updated_at = now();
  end if;
  return true;
end $$;
-- Undo drops the stored state AND its like/not_interested/dislike events, otherwise the ranker would keep excluding the title.
create function public.cm_feedback_clear(p_subject text, p_ml integer, p_op bigint default null) returns boolean language plpgsql as $$
declare t integer;
begin
  perform public.cm_check_subject(p_subject);
  select tmdb_id into t from public.movies where movielens_id = p_ml;
  if t is null then return true; end if;
  if not public.cm_op_accept(p_subject, t, p_op) then return false; end if;
  delete from public.movie_feedback where tmdb_id = t and (user_id = public.cm_uid(p_subject) or guest_id = public.cm_gid(p_subject));
  delete from public.user_events where tmdb_id = t and event_type in ('like','not_interested','dislike')
    and (user_id = public.cm_uid(p_subject) or guest_id = public.cm_gid(p_subject));
  return true;
end $$;
create function public.cm_feedback_get(p_subject text, p_ml integer) returns text language plpgsql stable as $$
begin
  perform public.cm_check_subject(p_subject);
  return (select f.state from public.movie_feedback f join public.movies m on m.tmdb_id = f.tmdb_id
    where m.movielens_id = p_ml and (f.user_id = public.cm_uid(p_subject) or f.guest_id = public.cm_gid(p_subject)));
end $$;

-- ---- history, merge, erasure ----
create function public.cm_erase_subject(p_subject text) returns jsonb language plpgsql as $$
declare a bigint; b bigint; c bigint; d bigint; e bigint;
begin
  perform public.cm_check_subject(p_subject);
  delete from public.user_events where user_id = public.cm_uid(p_subject) or guest_id = public.cm_gid(p_subject); get diagnostics a = row_count;
  delete from public.watchlist_items where user_id = public.cm_uid(p_subject) or guest_id = public.cm_gid(p_subject); get diagnostics b = row_count;
  delete from public.movie_ratings where user_id = public.cm_uid(p_subject) or guest_id = public.cm_gid(p_subject); get diagnostics c = row_count;
  delete from public.movie_feedback where user_id = public.cm_uid(p_subject) or guest_id = public.cm_gid(p_subject); get diagnostics d = row_count;
  delete from public.watched_movies where user_id = public.cm_uid(p_subject) or guest_id = public.cm_gid(p_subject); get diagnostics e = row_count;
  delete from public.feedback_ops where subject = p_subject;
  return jsonb_build_object('user_events', a, 'watchlist_items', b, 'movie_ratings', c, 'movie_feedback', d, 'watched_movies', e);
end $$;
create function public.cm_history_clear(p_subject text) returns void language plpgsql as $$
begin perform public.cm_erase_subject(p_subject); end $$;

-- Guest -> user merge, one transaction (a function body), idempotent per guest. Ratings keep the newer updated_at; for the
-- other tables the user's existing rows win.
create function public.cm_merge_guest(p_guest text, p_user text) returns jsonb language plpgsql as $$
declare g uuid; u uuid; ex public.identity_merges; ev bigint; wl bigint; rt bigint;
begin
  perform public.cm_check_subject(p_guest); perform public.cm_check_subject(p_user);
  if left(p_guest, 2) <> 'g:' or left(p_user, 2) <> 'u:' then raise exception 'invalid_subject' using errcode = '22023'; end if;
  g := public.cm_gid(p_guest); u := public.cm_uid(p_user);
  select * into ex from public.identity_merges where guest_id = g;
  if found then
    return jsonb_build_object('already_merged', true, 'events_moved', ex.events_moved, 'watchlist_moved', ex.watchlist_moved, 'ratings_moved', ex.ratings_moved);
  end if;
  perform public.cm_ensure_guest(p_guest);
  -- events: move those whose client_event_id the user does not already hold; the rest are dropped with the guest
  update public.user_events set user_id = u, guest_id = null
    where guest_id = g and not exists (select 1 from public.user_events x where x.user_id = u and x.client_event_id = user_events.client_event_id);
  get diagnostics ev = row_count;
  insert into public.watchlist_items (user_id, tmdb_id, added_at) select u, tmdb_id, added_at from public.watchlist_items where guest_id = g
    on conflict (user_id, tmdb_id) where user_id is not null do nothing;
  get diagnostics wl = row_count;
  insert into public.movie_ratings (user_id, tmdb_id, rating, updated_at) select u, tmdb_id, rating, updated_at from public.movie_ratings where guest_id = g
    on conflict (user_id, tmdb_id) where user_id is not null do update set rating = excluded.rating, updated_at = excluded.updated_at
    where excluded.updated_at > public.movie_ratings.updated_at;
  get diagnostics rt = row_count;
  insert into public.watched_movies (user_id, tmdb_id, watched_at) select u, tmdb_id, watched_at from public.watched_movies where guest_id = g
    on conflict (user_id, tmdb_id) where user_id is not null do nothing;
  insert into public.movie_feedback (user_id, tmdb_id, state, updated_at) select u, tmdb_id, state, updated_at from public.movie_feedback where guest_id = g
    on conflict (user_id, tmdb_id) where user_id is not null do nothing;
  delete from public.watchlist_items where guest_id = g;
  delete from public.movie_ratings where guest_id = g;
  delete from public.watched_movies where guest_id = g;
  delete from public.movie_feedback where guest_id = g;
  delete from public.feedback_ops where subject = p_guest;
  update public.guest_profiles set merged_into_user_id = u, merged_at = now() where guest_id = g;
  insert into public.identity_merges (guest_id, user_id, events_moved, watchlist_moved, ratings_moved) values (g, u, ev, wl, rt);
  return jsonb_build_object('already_merged', false, 'events_moved', ev, 'watchlist_moved', wl, 'ratings_moved', rt);
end $$;

-- ---- sessions (the sid itself never reaches the database: callers pass a hex SHA-256) ----
create function public.cm_session_create(p_sid_hash text, p_user uuid, p_ttl_seconds integer) returns void language plpgsql as $$
begin
  if p_sid_hash !~ '^[0-9a-f]{64}$' then raise exception 'invalid_session_hash' using errcode = '22023'; end if;
  insert into public.app_sessions (sid_hash, user_id, expires_at) values (decode(p_sid_hash, 'hex'), p_user, now() + make_interval(secs => p_ttl_seconds));
end $$;
create function public.cm_session_get(p_sid_hash text) returns jsonb language plpgsql stable as $$
begin
  if p_sid_hash !~ '^[0-9a-f]{64}$' then return null; end if;
  return (select jsonb_build_object('user_id', user_id, 'expires_at', public.cm_epoch(expires_at), 'revoked_at', public.cm_epoch(revoked_at))
          from public.app_sessions where sid_hash = decode(p_sid_hash, 'hex'));
end $$;
create function public.cm_session_revoke(p_sid_hash text, p_all boolean) returns void language plpgsql as $$
declare u uuid;
begin
  if p_sid_hash !~ '^[0-9a-f]{64}$' then return; end if;
  select user_id into u from public.app_sessions where sid_hash = decode(p_sid_hash, 'hex');
  if p_all and u is not null then
    update public.app_sessions set revoked_at = now() where user_id = u and revoked_at is null;
  else
    update public.app_sessions set revoked_at = now() where sid_hash = decode(p_sid_hash, 'hex') and revoked_at is null;
  end if;
end $$;

-- ---- audit, roles, flags, settings, privacy ----
create function public.cm_audit(p_actor text, p_action text, p_target_type text, p_target_id text, p_detail jsonb, p_request_id text) returns void language plpgsql as $$
declare actor uuid;
begin
  actor := case when p_actor ~ '^u:[0-9a-fA-F-]{36}$' then substr(p_actor, 3)::uuid end;
  insert into public.audit_logs (actor_user_id, action, target_type, target_id, after, request_id)
  values (actor, p_action, p_target_type, p_target_id, p_detail,
          case when p_request_id ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then p_request_id::uuid end);
end $$;
create function public.cm_audit_list(p_limit integer) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb) from (select id, coalesce('u:' || actor_user_id::text, 'system') as actor, action, target_type, target_id,
    after::text as detail, request_id::text as request_id, public.cm_epoch(created_at) as created_at
    from public.audit_logs order by id desc limit least(greatest(p_limit, 1), 1000)) x $$;

create function public.cm_roles_of(p_user uuid) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(role order by role), '[]'::jsonb) from public.admin_roles where user_id = p_user $$;
create function public.cm_role_grant(p_user uuid, p_role text, p_by uuid) returns void language sql as $$
  insert into public.admin_roles (user_id, role, granted_by) values (p_user, p_role, p_by) on conflict do nothing $$;
create function public.cm_role_revoke(p_user uuid, p_role text) returns void language plpgsql as $$
begin
  if p_role = 'super_admin' and (select count(*) from public.admin_roles where role = 'super_admin') <= 1 then
    raise exception 'last_super_admin' using errcode = 'P0001';
  end if;
  delete from public.admin_roles where user_id = p_user and role = p_role;
end $$;
create function public.cm_roles_all() returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb) from (select user_id::text as user_id, role, granted_by::text as granted_by, public.cm_epoch(granted_at) as granted_at
    from public.admin_roles order by granted_at, user_id, role) x $$;

create function public.cm_flag_rows() returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb) from (select key, enabled, updated_by::text as updated_by, public.cm_epoch(updated_at) as updated_at from public.feature_flags order by key) x $$;
create function public.cm_flag_set(p_key text, p_enabled boolean, p_actor text) returns void language sql as $$
  insert into public.feature_flags (key, enabled, updated_by) values (p_key, p_enabled, case when p_actor ~ '^u:[0-9a-fA-F-]{36}$' then substr(p_actor, 3)::uuid end)
  on conflict (key) do update set enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = now() $$;
create function public.cm_setting_get(p_key text) returns text language sql stable as $$ select value from public.app_settings where key = p_key $$;
create function public.cm_setting_set(p_key text, p_value text, p_actor text) returns void language plpgsql as $$
begin
  if p_value is null or p_value = '' then delete from public.app_settings where key = p_key; return; end if;
  insert into public.app_settings (key, value, updated_by) values (p_key, p_value, case when p_actor ~ '^u:[0-9a-fA-F-]{36}$' then substr(p_actor, 3)::uuid end)
  on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
end $$;

create function public.cm_privacy_record(p_subject_hash text, p_kind text, p_requested_by text) returns void language sql as $$
  insert into public.privacy_requests (subject_hash, kind, requested_by) values (p_subject_hash, p_kind, p_requested_by) $$;
create function public.cm_privacy_list(p_limit integer) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb) from (select id, subject_hash, kind, status, public.cm_epoch(created_at) as created_at
    from public.privacy_requests order by id desc limit least(greatest(p_limit, 1), 1000)) x $$;
create function public.cm_privacy_counts() returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb) from (select kind, count(*)::int as n from public.privacy_requests group by kind) x $$;

-- ---- rate limiting (fixed window; also prunes old windows) ----
create function public.cm_rate_hit(p_key text, p_limit integer, p_window_seconds integer) returns jsonb language plpgsql as $$
declare w timestamptz; c integer; nowe bigint := extract(epoch from now())::bigint;
begin
  if p_window_seconds < 1 or p_limit < 0 then raise exception 'invalid_window' using errcode = '22023'; end if;
  w := to_timestamp((nowe / p_window_seconds) * p_window_seconds);
  insert into public.rate_limits (key, window_start, count) values (p_key, w, 1)
  on conflict (key, window_start) do update set count = public.rate_limits.count + 1 returning count into c;
  if random() < 0.01 then delete from public.rate_limits where window_start < now() - interval '2 hours'; end if;
  return jsonb_build_object('allowed', c <= p_limit, 'remaining', greatest(0, p_limit - c), 'retry_after', (extract(epoch from w)::bigint + p_window_seconds) - nowe);
end $$;

-- ---- analytics (aggregates only) and counts ----
create function public.cm_events_by_type(p_since_seconds integer) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb) from (select event_type as type, count(*)::int as n, count(distinct coalesce(user_id, guest_id))::int as subjects
    from public.user_events where occurred_at >= now() - make_interval(secs => p_since_seconds) group by event_type order by n desc, type) x $$;
create function public.cm_events_by_day(p_days integer) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb) from (select to_char(occurred_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::int as n
    from public.user_events where occurred_at >= now() - make_interval(days => p_days) group by 1 order by 1) x $$;
create function public.cm_events_by_surface(p_since_seconds integer, p_type text) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb) from (select coalesce(surface, '(none)') as surface, count(*)::int as n from public.user_events
    where occurred_at >= now() - make_interval(secs => p_since_seconds) and (p_type is null or event_type = p_type) group by 1 order by n desc, 1 limit 20) x $$;
create function public.cm_user_summary() returns jsonb language sql stable as $$
  select jsonb_build_object(
    'guests', (select count(*) from public.guest_profiles),
    'merged_guests', (select count(*) from public.identity_merges),
    'active_sessions', (select count(*) from public.app_sessions where revoked_at is null and expires_at > now()),
    'revoked_sessions', (select count(*) from public.app_sessions where revoked_at is not null),
    'staff_accounts', (select count(distinct user_id) from public.admin_roles),
    'role_holders', coalesce((select jsonb_agg(x) from (select role, count(*)::int as n from public.admin_roles group by role order by role) x), '[]'::jsonb)) $$;
create function public.cm_db_counts() returns jsonb language sql stable as $$
  select jsonb_build_object('user_events', (select count(*) from public.user_events), 'watchlist_items', (select count(*) from public.watchlist_items),
    'movie_ratings', (select count(*) from public.movie_ratings), 'audit_logs', (select count(*) from public.audit_logs), 'rate_limits', (select count(*) from public.rate_limits)) $$;
create function public.cm_stats() returns jsonb language sql stable as $$
  select jsonb_build_object('events', (select count(*) from public.user_events),
    'events_last_24h', (select count(*) from public.user_events where occurred_at > now() - interval '24 hours'),
    'subjects', (select count(distinct coalesce(user_id, guest_id)) from public.user_events),
    'watchlist_items', (select count(*) from public.watchlist_items), 'ratings', (select count(*) from public.movie_ratings),
    'audit_entries', (select count(*) from public.audit_logs)) $$;

-- ---- privileges: server key only ----
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'cm\_%' loop
    -- run with the owner's rights and a pinned search_path, so they work whether or not the calling role bypasses RLS
    execute format('alter function %s security definer set search_path = public, pg_temp', f.sig);
    execute format('revoke all on function %s from public', f.sig);
    -- anon/authenticated exist on InsForge (and in the test stub); guard so the migration also parses elsewhere
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f.sig); end if;
  end loop;
end $$;
