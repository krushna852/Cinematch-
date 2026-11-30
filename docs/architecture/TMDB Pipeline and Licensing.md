# TMDB Pipeline and Licensing

## Licensing finding (VERIFIED 2026-11-24, themoviedb.org/api-terms-of-use)

Quoted clauses from the terms page:

- You may not "cache, for longer than 6 months, any information obtained through or from TMDB or the TMDB APIs".
- You may not "use the TMDB APIs or TMDB Content in connection with, including for training, a machine learning (ML) or artificial intelligence (AI) based Application".
- The licence "does not permit any commercial use"; commercial examples include "training or validating a machine learning or artificial intelligence system ... using TMDB content" and collecting data sets containing TMDB content for that purpose. Commercial use needs a written agreement with TMDB.
- A prominent attribution notice is required (already in the footer and Credits page).

**Consequences for CineMatch AI (owner decision needed):**

1. TMDB content must never enter the recommender's training or evaluation. The baseline model keeps using MovieLens only. This is enforced by convention (records are tagged `use: display-only`), not by code.
2. Because the product is itself an ML recommender application, the clause "in connection with ... an ML based Application" may apply even to display-only use. This is a reading of the terms, not legal advice. The safe path is to email TMDB and get written confirmation (or a commercial agreement) before any public deployment. Treat as **UNRESOLVED**.
3. Cached records expire after 150 days (inside the 6-month limit); `expires_at` is stored per record and the admin Metadata sync page counts expired records.

## Pipeline (`machine-learning/enrichment/`)

- `tmdb_pipeline.py`: `TmdbClient` (bearer read token from environment only, ~20 req/s self-limit, retry with exponential backoff, honours `Retry-After` on 429, retries 5xx, 404 is permanent, 401/403 is fatal), `normalise_movie` (title, original title, year, genres, language, overview, poster, up to 3 alternative English/no-language posters, backdrop, rating, director, 10 cast, up to 3 YouTube trailers, watch providers per region), `enrich` (resumable, per-item append to `ok.jsonl` / `failed.jsonl`, year-mismatch flag against MovieLens, duplicate `tmdbId` detection in `read_links`), `coverage_report` (real poster coverage counted from data, separate from fallback need).
- `run_tmdb_enrichment.py`: CLI. Needs `TMDB_READ_ACCESS_TOKEN` in the environment or the git-ignored `apps/web-app/.env.local`, **and** `TMDB_TERMS_ACK=display-only-noncommercial` (the pipeline refuses to call TMDB otherwise, so the licence question is an explicit owner action).
- Output goes to `data/tmdb-cache/` (git-ignored).
- **Tests:** 6 pytest cases with a fake transport (normalisation, no invented fields, expiry, terms gate, 429/5xx backoff, resumability and transient-vs-permanent failures, fatal auth, mismatch flag, duplicates, coverage). **No request has been sent to TMDB; the token has not been provided, so live behaviour is UNVERIFIED.**
- Not built: the regional lists (Now Playing, Upcoming, Trending, Discover by region) fetchers and the web adapters that would read them. The Discover pages keep saying "not available yet" instead of showing simulated lists.
