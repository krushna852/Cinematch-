-- CineMatch AI migration 0002: identity-adjacent and behaviour data
-- STATUS: applied to the CineMatch AI InsForge project on 2026-11-26 as version 20261126100002. Server-key RPC execution and table RLS were verified there.
-- Owner model: a row belongs to EITHER an authenticated user (user_id -> auth.users) OR a guest (guest_id),
-- never both. Guests have no JWT, so guest rows are written by the server with the server key only.

create table public.user_profiles (
  user_id             uuid primary key references auth.users (id) on delete cascade,
  display_name        text check (display_name is null or length(display_name) <= 80),
  avatar_url          text,
  region              char(2) not null default 'IN',
  preferred_languages char(2)[] not null default '{}',
  settings            jsonb not null default '{}'::jsonb,
  status              text not null default 'active' check (status in ('active','deactivated')),
  created_at          timestamptz not null default now()
);

create table public.guest_profiles (
  guest_id            uuid primary key,
  first_seen          timestamptz not null default now(),
  last_seen           timestamptz not null default now(),
  merged_into_user_id uuid references auth.users (id) on delete set null,
  merged_at           timestamptz,
  ua_family           text
);
create index guest_profiles_merged_idx on public.guest_profiles (merged_into_user_id);
create index guest_profiles_last_seen_idx on public.guest_profiles (last_seen);

create table public.identity_merges (
  id               bigint generated always as identity primary key,
  guest_id         uuid not null unique references public.guest_profiles (guest_id) on delete cascade,
  user_id          uuid not null references auth.users (id) on delete cascade,
  events_moved     integer not null default 0,
  watchlist_moved  integer not null default 0,
  ratings_moved    integer not null default 0,
  status           text not null default 'done',
  created_at       timestamptz not null default now()
);

create table public.app_sessions (
  sid_hash             bytea primary key,
  user_id              uuid not null references auth.users (id) on delete cascade,
  created_at           timestamptz not null default now(),
  last_seen_at         timestamptz not null default now(),
  expires_at           timestamptz not null,
  revoked_at           timestamptz,
  ua_family            text,
  insforge_refresh_enc bytea
);
create index app_sessions_user_active_idx on public.app_sessions (user_id) where revoked_at is null;

create table public.user_events (
  id              bigint generated always as identity primary key,
  user_id         uuid references auth.users (id) on delete cascade,
  guest_id        uuid references public.guest_profiles (guest_id) on delete cascade,
  tmdb_id         integer not null references public.movies (tmdb_id) on delete cascade,
  event_type      text not null check (event_type in ('impression','click','detail_view','trailer_play','like','dislike','not_interested',
                                                      'watchlist_add','watchlist_remove','rate','watched','provider_click','search_click')),
  value           real check (value is null or value between 0.5 and 5),
  surface         text,
  rec_log_id      bigint,
  client_event_id uuid not null,
  occurred_at     timestamptz not null default now(),
  constraint user_events_one_owner check (num_nonnulls(user_id, guest_id) = 1)
);
-- Idempotency: the same owner may log a given client_event_id only once.
create unique index user_events_idempotency_idx on public.user_events ((coalesce(user_id, guest_id)), client_event_id);
create index user_events_user_time_idx on public.user_events (user_id, occurred_at desc) where user_id is not null;
create index user_events_guest_time_idx on public.user_events (guest_id, occurred_at desc) where guest_id is not null;
create index user_events_movie_time_idx on public.user_events (tmdb_id, occurred_at);

create table public.watchlist_items (
  id       bigint generated always as identity primary key,
  user_id  uuid references auth.users (id) on delete cascade,
  guest_id uuid references public.guest_profiles (guest_id) on delete cascade,
  tmdb_id  integer not null references public.movies (tmdb_id) on delete cascade,
  added_at timestamptz not null default now(),
  constraint watchlist_one_owner check (num_nonnulls(user_id, guest_id) = 1)
);
create unique index watchlist_user_movie_idx on public.watchlist_items (user_id, tmdb_id) where user_id is not null;
create unique index watchlist_guest_movie_idx on public.watchlist_items (guest_id, tmdb_id) where guest_id is not null;

create table public.movie_ratings (
  id         bigint generated always as identity primary key,
  user_id    uuid references auth.users (id) on delete cascade,
  guest_id   uuid references public.guest_profiles (guest_id) on delete cascade,
  tmdb_id    integer not null references public.movies (tmdb_id) on delete cascade,
  rating     numeric(2,1) not null check (rating between 0.5 and 5 and (rating * 2) = trunc(rating * 2)),
  updated_at timestamptz not null default now(),
  constraint ratings_one_owner check (num_nonnulls(user_id, guest_id) = 1)
);
create unique index ratings_user_movie_idx on public.movie_ratings (user_id, tmdb_id) where user_id is not null;
create unique index ratings_guest_movie_idx on public.movie_ratings (guest_id, tmdb_id) where guest_id is not null;

create table public.watched_movies (
  id                bigint generated always as identity primary key,
  user_id           uuid references auth.users (id) on delete cascade,
  guest_id          uuid references public.guest_profiles (guest_id) on delete cascade,
  tmdb_id           integer not null references public.movies (tmdb_id) on delete cascade,
  watched_on        date not null default current_date check (watched_on <= current_date),
  exclude_from_recs boolean not null default true,
  constraint watched_one_owner check (num_nonnulls(user_id, guest_id) = 1)
);
create unique index watched_user_movie_idx on public.watched_movies (user_id, tmdb_id) where user_id is not null;
create unique index watched_guest_movie_idx on public.watched_movies (guest_id, tmdb_id) where guest_id is not null;

create table public.movie_feedback (
  id         bigint generated always as identity primary key,
  user_id    uuid references auth.users (id) on delete cascade,
  guest_id   uuid references public.guest_profiles (guest_id) on delete cascade,
  tmdb_id    integer not null references public.movies (tmdb_id) on delete cascade,
  state      text not null check (state in ('like','not_interested')),
  updated_at timestamptz not null default now(),
  constraint feedback_one_owner check (num_nonnulls(user_id, guest_id) = 1)
);
create unique index feedback_user_movie_idx on public.movie_feedback (user_id, tmdb_id) where user_id is not null;
create unique index feedback_guest_movie_idx on public.movie_feedback (guest_id, tmdb_id) where guest_id is not null;

create table public.rate_limits (
  key          text not null,
  window_start timestamptz not null,
  count        integer not null default 1 check (count >= 0),
  primary key (key, window_start)
);

create table public.deletion_requests (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references auth.users (id) on delete cascade,
  requested_at timestamptz not null default now(),
  status       text not null default 'pending' check (status in ('pending','processing','done','failed')),
  completed_at timestamptz,
  processed_by uuid references auth.users (id) on delete set null
);
create index deletion_requests_status_idx on public.deletion_requests (status);
