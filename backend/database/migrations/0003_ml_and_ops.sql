-- CineMatch AI migration 0003: model registry, evaluation, recommendation logs, admin and operations
-- STATUS: applied to the CineMatch AI InsForge project on 2026-11-26 as version 20261126100003. Server-key RPC execution and table RLS were verified there.

create table public.model_versions (
  id               bigint generated always as identity primary key,
  semver           text not null unique check (semver ~ '^\d+\.\d+\.\d+$'),
  git_sha          text,
  dataset_snapshot text not null,
  params           jsonb not null default '{}'::jsonb,
  metrics          jsonb not null default '{}'::jsonb,
  artifact_uri     text,
  status           text not null default 'staged' check (status in ('staged','active','retired')),
  activated_by     uuid references auth.users (id) on delete set null,
  activated_at     timestamptz,
  created_at       timestamptz not null default now()
);
-- At most one active model at a time (atomic activation = status switch).
create unique index model_versions_single_active_idx on public.model_versions (status) where status = 'active';

create table public.movie_similarities (
  model_version_id bigint not null references public.model_versions (id) on delete cascade,
  tmdb_id          integer not null references public.movies (tmdb_id) on delete cascade,
  neighbor_id      integer not null references public.movies (tmdb_id) on delete cascade,
  score            real not null check (score between -1 and 1),
  rank             smallint not null check (rank >= 1),
  shared_reason    text,
  primary key (model_version_id, tmdb_id, rank),
  constraint similarity_not_self check (tmdb_id <> neighbor_id)
);
create index movie_similarities_lookup_idx on public.movie_similarities (model_version_id, tmdb_id);

create table public.evaluation_runs (
  id               bigint generated always as identity primary key,
  model_version_id bigint not null references public.model_versions (id) on delete cascade,
  dataset          text not null,
  split            text not null,
  k                smallint,
  metric           text not null,
  value            double precision not null,
  ci_low           double precision,
  ci_high          double precision,
  run_at           timestamptz not null default now()
);
create index evaluation_runs_model_idx on public.evaluation_runs (model_version_id);

create table public.recommendation_profiles (
  id               bigint generated always as identity primary key,
  user_id          uuid references auth.users (id) on delete cascade,
  guest_id         uuid references public.guest_profiles (guest_id) on delete cascade,
  top_genres       jsonb not null default '[]'::jsonb,
  event_count      integer not null default 0,
  model_version_id bigint references public.model_versions (id) on delete set null,
  updated_at       timestamptz not null default now(),
  constraint profile_one_owner check (num_nonnulls(user_id, guest_id) = 1)
);
create unique index recommendation_profiles_user_idx on public.recommendation_profiles (user_id) where user_id is not null;
create unique index recommendation_profiles_guest_idx on public.recommendation_profiles (guest_id) where guest_id is not null;

create table public.recommendation_logs (
  id               bigint generated always as identity primary key,
  user_id          uuid references auth.users (id) on delete cascade,
  guest_id         uuid references public.guest_profiles (guest_id) on delete cascade,
  surface          text not null,
  model_version_id bigint references public.model_versions (id) on delete set null,
  request_id       uuid,
  items            jsonb not null,
  created_at       timestamptz not null default now(),
  constraint reclog_one_owner check (num_nonnulls(user_id, guest_id) = 1)
);
create index recommendation_logs_created_idx on public.recommendation_logs (created_at);

create table public.admin_roles (
  user_id    uuid not null references auth.users (id) on delete cascade,
  role       text not null check (role in ('super_admin','content_admin','ml_admin','analyst','moderator')),
  granted_by uuid references auth.users (id) on delete set null,
  granted_at timestamptz not null default now(),
  primary key (user_id, role)
);

create table public.audit_logs (
  id            bigint generated always as identity primary key,
  actor_user_id uuid references auth.users (id) on delete set null,
  action        text not null,
  target_type   text,
  target_id     text,
  before        jsonb,
  after         jsonb,
  ip_hash       text,
  request_id    uuid,
  created_at    timestamptz not null default now()
);
create index audit_logs_created_idx on public.audit_logs (created_at);
create index audit_logs_actor_idx on public.audit_logs (actor_user_id);

create table public.sync_jobs (
  id          bigint generated always as identity primary key,
  job_type    text not null,
  status      text not null default 'queued' check (status in ('queued','running','succeeded','failed','cancelled')),
  cursor      jsonb,
  attempts    smallint not null default 0,
  last_error  text,
  started_at  timestamptz,
  finished_at timestamptz,
  created_at  timestamptz not null default now()
);
create index sync_jobs_status_idx on public.sync_jobs (status);

create table public.sync_job_items (
  id         bigint generated always as identity primary key,
  job_id     bigint not null references public.sync_jobs (id) on delete cascade,
  tmdb_id    integer,
  status     text not null default 'pending' check (status in ('pending','ok','failed','skipped')),
  last_error text,
  updated_at timestamptz not null default now()
);
create index sync_job_items_job_idx on public.sync_job_items (job_id, status);
