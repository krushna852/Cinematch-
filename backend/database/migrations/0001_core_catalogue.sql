-- CineMatch AI migration 0001: core catalogue (P0 subset of Research Pack 3.2)
-- STATUS: applied to the CineMatch AI InsForge project on 2026-11-26 as version 20261126100001. Server-key RPC execution and table RLS were verified there.
-- Apply only to an isolated development project after owner approval. Statically validated by tests/backend/test_migrations_static.py.

create extension if not exists pg_trgm;

create table public.movies (
  tmdb_id         integer primary key,
  imdb_id         text unique,
  movielens_id    integer unique,
  title           text not null check (length(title) between 1 and 500),
  original_title  text,
  original_language char(2),
  overview        text,
  release_date    date,
  runtime_min     smallint check (runtime_min is null or runtime_min between 1 and 1000),
  vote_average    numeric(3,1) check (vote_average is null or vote_average between 0 and 10),
  vote_count      integer not null default 0 check (vote_count >= 0),
  popularity      real,
  adult           boolean not null default false,
  status          text,
  poster_path     text check (poster_path is null or poster_path ~ '^/[A-Za-z0-9_-]{8,64}\.(jpg|jpeg|png|webp)$'),
  backdrop_path   text check (backdrop_path is null or backdrop_path ~ '^/[A-Za-z0-9_-]{8,64}\.(jpg|jpeg|png|webp)$'),
  poster_status   text not null default 'missing' check (poster_status in ('ok','alt','missing','broken')),
  is_active       boolean not null default true,
  search_tsv      tsvector generated always as (to_tsvector('simple', coalesce(title,'') || ' ' || coalesce(original_title,''))) stored,
  tmdb_synced_at  timestamptz,
  content_hash    text,
  created_at      timestamptz not null default now()
);
create index movies_search_tsv_idx on public.movies using gin (search_tsv);
create index movies_title_trgm_idx on public.movies using gin (title gin_trgm_ops);
create index movies_language_popularity_idx on public.movies (original_language, popularity desc);
create index movies_release_date_idx on public.movies (release_date desc);

create table public.genres (
  genre_id integer primary key,
  name     text not null unique
);

create table public.movie_genres (
  tmdb_id  integer not null references public.movies (tmdb_id) on delete cascade,
  genre_id integer not null references public.genres (genre_id) on delete restrict,
  primary key (tmdb_id, genre_id)
);
create index movie_genres_genre_idx on public.movie_genres (genre_id);

create table public.languages (
  code         char(2) primary key,
  english_name text not null,
  native_name  text,
  is_indian    boolean not null default false
);

create table public.movie_images (
  tmdb_id           integer not null references public.movies (tmdb_id) on delete cascade,
  kind              text not null check (kind in ('poster','backdrop','logo')),
  file_path         text not null check (file_path ~ '^/[A-Za-z0-9_-]{8,64}\.(jpg|jpeg|png|webp)$'),
  iso_639_1         char(2),
  vote_average      real,
  width             integer,
  height            integer,
  rank              smallint not null default 0,
  last_check_status smallint,
  last_checked_at   timestamptz,
  primary key (tmdb_id, file_path)
);
create index movie_images_rank_idx on public.movie_images (tmdb_id, kind, rank);

create table public.movie_videos (
  tmdb_id      integer not null references public.movies (tmdb_id) on delete cascade,
  youtube_key  text not null check (youtube_key ~ '^[A-Za-z0-9_-]{6,20}$'),
  type         text not null,
  official     boolean not null default false,
  iso_639_1    char(2),
  published_at timestamptz,
  rank         smallint not null default 0,
  primary key (tmdb_id, youtube_key)
);

create table public.watch_providers (
  provider_id      integer primary key,
  name             text not null,
  logo_path        text,
  display_priority integer
);

create table public.movie_watch_providers (
  tmdb_id         integer not null references public.movies (tmdb_id) on delete cascade,
  region          char(2) not null,
  provider_id     integer not null references public.watch_providers (provider_id) on delete cascade,
  kind            text not null check (kind in ('flatrate','rent','buy','ads','free')),
  tmdb_watch_link text,
  fetched_at      timestamptz not null default now(),
  primary key (tmdb_id, region, provider_id, kind)
);
create index movie_watch_providers_region_idx on public.movie_watch_providers (region, provider_id);

create table public.poster_health_checks (
  id          bigint generated always as identity primary key,
  tmdb_id     integer not null references public.movies (tmdb_id) on delete cascade,
  url_size    text not null,
  http_status smallint,
  latency_ms  integer,
  checked_at  timestamptz not null default now()
);
create index poster_health_checked_idx on public.poster_health_checks (checked_at);
create index poster_health_status_idx on public.poster_health_checks (http_status);
