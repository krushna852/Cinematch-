-- CineMatch AI migration 0006: release_year for MovieLens-only catalogue rows
-- STATUS: applied to the CineMatch AI InsForge project on 2026-11-26 as version 20261126100006. Server-key RPC execution and table RLS were verified there.
-- MovieLens gives a year but no release date; inventing "YYYY-01-01" would fabricate precision (ADR-035).
-- Additive and idempotent; no destructive statement.

alter table public.movies add column if not exists release_year smallint
  check (release_year is null or release_year between 1870 and 2200);
