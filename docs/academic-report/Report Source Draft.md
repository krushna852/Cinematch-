# CineMatch AI: Report Source Draft

Working source for the final B.Sc. Data Science report. Every figure is taken from a file in this repository; where something was not measured it says so. Numbers: `results/evaluation-results.json` (primary protocol), `results/ablation-study.json` (follow-up), test counts from `docs/architecture/Testing Status.md`.

## 1. Abstract

CineMatch AI is a movie discovery web application that recommends films from a user's recent behaviour and explains every recommendation. The recommender is classical machine learning: TF-IDF text features over MovieLens genres, tags and title terms, cosine similarity, a recency-weighted interest vector with negative feedback, a popularity prior, diversity re-ranking (MMR) and a small exploration share. It was evaluated offline on MovieLens ml-latest-small (579 eligible users) with a per-user temporal split, bootstrap confidence intervals and validation-only model selection. The hybrid improves on content-only baselines (NDCG@10 0.0334 vs 0.0056 for TF-IDF cosine) but scores below the most-popular baseline (0.0792) and user-based collaborative filtering (0.1088). A follow-up ablation shows why: genre-only features work best, popularity dominates this dataset, and an item-collaborative term lifts the system to the level of user-kNN (0.1104, overlapping confidence intervals). The application (Next.js, TypeScript, SQLite development store) has guest and account identity, privacy controls, an admin console, an installable PWA and a browser test suite. A cloud backend (InsForge) and TMDB metadata are prepared but not yet connected.

## 2. Objectives

1. Build a recommender whose reasons can be shown to users.
2. Evaluate it honestly against simple baselines and report negative results.
3. Wrap it in a secure, accessible, installable web product with privacy controls.
4. Keep every claim reproducible from committed code and data files.

## 3. Problem statement

Choosing a film is hard because catalogues are large and generic popularity lists ignore taste. Existing systems (large streaming platforms) are opaque and use proprietary behaviour data. A student-scale system must work with a small public dataset, avoid unlicensed data, and still show a measurable benefit and a clear explanation.

## 4. Existing and proposed systems

Existing: popularity lists, genre filters, collaborative filtering on private interaction logs. Proposed: a transparent hybrid of content similarity, recent behaviour, popularity and diversity, with admin-visible evaluation and honest limits. It is not a replacement for large-scale collaborative systems; the evaluation shows where it falls short.

## 5. Dataset and preprocessing

MovieLens ml-latest-small: 9,742 movies, ratings from 610 users, 579 users with at least 10 positive ratings (rating >= 4) eligible for evaluation. Titles are normalised (trailing year extracted, article reordering), genres parsed, tags tokenised. Split per user by time: 70% train, 10% validation, 20% test; popularity statistics come from the training window only; a leakage test checks all 579 users. Known leak: the tag file spans all users and times (shared by every variant). TMDB metadata is **not** used for training: its terms forbid ML-training use (see `docs/architecture/TMDB Pipeline and Licensing.md`).

## 6. Feature engineering, TF-IDF and cosine similarity

Each film becomes a token document: genre tokens (repeated by weight), tag tokens, title tokens and a decade token. TF-IDF uses sublinear term frequency, `min_df` 2, `max_df` 0.6, L2 normalisation, so the dot product of two vectors equals their cosine similarity. A CountVectorizer (binary, L2) is the comparison representation; TruncatedSVD gives compact vectors. Top-50 neighbours per film are computed with chunked sparse multiplication (no dense N x N matrix). Ablation result: the genre-only representation was best (test NDCG@10 0.0529 vs 0.0334 for the committed mix); Count vs TF-IDF was within noise (0.0355 vs 0.0334); SVD-64 was close (0.0505) and larger dimensions worse.

## 7. Hybrid ranking

For a user, events become signed weights (a 5-star rating is +3, a 0.5-star rating is -3), decayed by recency, then split into a positive and a negative interest vector. Score = 0.55 x cosine(positive) - 0.25 x cosine(negative) + 0.2 x popularity prior, blended toward popularity when fewer than 3 positive signals exist. MMR (lambda 0.7) re-ranks for diversity; about 10% of slots are exploratory. The TypeScript runtime ranker and the Python evaluation reference produce the same scores (5 fixture cases, parity test).

## 8. Evaluation methodology

Metrics: Precision, Recall, NDCG and hit rate at 10 and 20, catalogue coverage, intra-list diversity, novelty. 95% bootstrap confidence intervals over users. Configurations are chosen on the validation window and reported once on test. Baselines: random, most popular, Bayesian top-rated, Count cosine, TF-IDF cosine, user-kNN CF.

## 9. Results

Primary (test NDCG@10): random 0.0034; TF-IDF cosine 0.0056; Count cosine 0.0072; hybrid 0.0334; hybrid + MMR 0.0404; most popular 0.0792; Bayesian top-rated 0.0795; user-kNN 0.1088. Paired hybrid minus TF-IDF: +0.0277 (95% CI 0.0216 to 0.0342).

Follow-up (see `ML Ablation Results.md`): tuned content-only 0.0835 (CI 0.0719 to 0.0964; popularity 0.0792) with coverage 0.021 vs 0.106; with an item-CF term 0.1104 (CI 0.0975 to 0.1240; user-kNN 0.1088). The tuned system tracks popularity in all user segments. **Conclusion stated plainly:** the original hybrid underperforms popularity; retuning removes the gap mainly by leaning on popularity at the cost of coverage; only adding collaborative information matches user-kNN, and the product does not collect that data yet. The primary results were not changed by the follow-up study.

## 10. System architecture and data flow

Browser, Next.js server (BFF: all browser calls go to the app's own `/api`), repository layer, store. Local mode: MovieLens-derived catalogue files plus SQLite. Prepared mode: the asynchronous InsForge REST/RPC adapter shares a data-port contract with SQLite and passes local PGlite contract tests with stub authentication. Real InsForge PostgreSQL grants, RLS, OTP and OAuth have **not** been tested on an approved isolated service, so the production backend is not verified. Data flow for a click: browser event with a client UUID, POST `/api/events` with CSRF token and origin check, idempotent insert, ranker reads recent events on the next feed request, response carries reason codes.

```mermaid
erDiagram
  AUTH_USERS ||--o| USER_PROFILES : has
  AUTH_USERS ||--o{ USER_EVENTS : owns
  GUEST_PROFILES ||--o{ USER_EVENTS : owns
  GUEST_PROFILES ||--o| IDENTITY_MERGES : merged_by
  AUTH_USERS ||--o{ WATCHLIST_ITEMS : owns
  AUTH_USERS ||--o{ MOVIE_RATINGS : owns
  AUTH_USERS ||--o{ APP_SESSIONS : has
  AUTH_USERS ||--o{ ADMIN_ROLES : granted
  MOVIES ||--o{ USER_EVENTS : about
  MOVIES ||--o{ MOVIE_GENRES : tagged
  GENRES ||--o{ MOVIE_GENRES : tags
  MODEL_VERSIONS ||--o{ MOVIE_SIMILARITIES : holds
  AUTH_USERS ||--o{ AUDIT_LOGS : acts
```

Source of truth: `backend/database/migrations/0001-0007`. Migrations 0001–0004 establish the base catalogue, user-data, ML/operations schema and RLS; 0005–0007 add backend functions, release-year metadata and retention/privacy operations. An event row has exactly one owner (user or guest); the same owner cannot log a client event id twice.

## 11. API structure

Public reads: movies, similar, search, suggest, feed, health, session. Owner-scoped writes (CSRF, origin, rate limit): events, watchlist, ratings, feedback, watched, history clear; export. Admin (permission per section): overview, catalogue, sync, media, analytics, users, privacy, health, models, flags, settings, audit, roles. Errors share one JSON shape with a request id and never expose internals.

## 12. Security

Signed httpOnly guest cookie, subject-bound CSRF token, origin check, per-request nonce CSP, security headers, rate limiting, input validation (zod), server-side role matrix tested for every persona, error redaction, audit log of privileged actions, development authentication refused in production, secrets only in ignored env files, service worker never touches `/api`. Dependency audit: 0 vulnerabilities after patching Next.js to 16.4.6. Not yet done: real authentication against the cloud provider, penetration testing beyond the automated suite.

## 13. Testing

Latest completed gates from the 2026-11-25 engineering handoff: **32 Python pytest passed**, **243 Vitest passed** (including PostgreSQL-compatible PGlite migrations and stub-auth adapter contracts), TypeScript/ESLint/build passed, and `npm audit` reported zero vulnerabilities. Browser results: Chromium **337/337**, Firefox **239/239** in the previous full run, and WebKit **239/239** on a later targeted project rerun; the 2026-11-26 attempt at an uninterrupted **815-test three-browser suite was interrupted** during Firefox after one Next.js navigation-stream error; the affected flow was corrected and rerun **3/3 Firefox, 1/1 Chromium, 1/1 WebKit**. No single uninterrupted 815/815 passing run is claimed. The Chromium-only checks cover axe accessibility, responsive layouts, security headers, performance budgets and PWA behavior. Full results and environment distinctions are in `docs/architecture/Testing Status.md` and `docs/architecture/FINAL LOCAL ENGINEERING HANDOFF.md`. None of these tests establishes live InsForge or TMDB service integration.

## 14. Limitations

MovieLens ratings stand in for clicks; the dataset ends in 2018; the tag file leaks across time; one test window; no user study; no live cloud authentication; TMDB cannot be used for training and its use inside an ML product needs written clearance; a heavy popularity weight raises accuracy and lowers coverage; ml-32m not evaluated.

## 15. Future improvements

Collaborative signal from real clicks once collected; learned blend weights; richer licensed content features; exposure-aware evaluation on real traffic; ml-32m with sampled users; real InsForge adapter and authentication verification on an authorized isolated target; monitored backups and retention; regional discovery from TMDB only after licensing is settled.

## 16. Viva preparation (short answers)

- **Why does your model lose to popularity?** On MovieLens, popularity is the strongest single signal; the first hybrid weighted it too little and used noisy features. Retuning closes the gap but mostly by becoming more popularity-driven (coverage 0.021).
- **Why TF-IDF, not embeddings?** Interpretable, no training data needed, runs cheaply in the browser-facing server; features here are mostly categorical.
- **How do you avoid leakage?** Per-user temporal split, train-only priors, validation-only selection, automated leakage check; one known leak (tags) is disclosed.
- **What is NDCG?** Rank-discounted gain of relevant items, normalised by the best possible ordering; here relevant = held-out positive ratings.
- **How is a recommendation explained?** Each item carries a reason code (because you liked X, exploring, popular), shown to the user.
- **What if a user has no history?** Score blends to popularity until 3 positive signals exist.
- **Is TMDB data used to train?** No. The offline model uses MovieLens; TMDB display enrichment is also currently disabled pending licensing clearance for this AI/ML application.
- **What is not finished?** Live cloud authentication and database verification, TMDB live enrichment and regional lists, and public hosting are blocked by approvals, provider configuration or licensing; monitoring, backup drills and real-device validation also remain open.

---

## 17. Introduction

Film catalogues are large and most people choose from a short list: whatever is popular, or whatever a service pushes. CineMatch AI asks how far a small, transparent system can go with public data. It recommends from a visitor's recent behaviour (clicks, likes, ratings, hides), explains each suggestion in plain words, and keeps the visitor in control: they can hide a film, undo it, export their data and erase it. It is an academic project; the evaluation is offline and the product is not deployed.

## 18. Data-flow diagram (a click becomes a better feed)

```mermaid
flowchart LR
  V[Visitor browser] -->|1 click, with CSRF token| BFF[Next.js server: /api/events]
  BFF -->|2 validate origin, token, limits| RL[(rate limit)]
  BFF -->|3 idempotent insert by client event id| DP[Data port]
  DP -->|dev| SQ[(SQLite)]
  DP -.->|production, not yet verified| IF[(InsForge PostgreSQL via cm_* functions)]
  V -->|4 request feed| F[/api/feed/]
  F -->|5 read recent events| DP
  F -->|6 rank: interest vector, popularity, MMR, exploration| R[TypeScript ranker]
  R -->|7 items with reason codes| V
  ML[Offline Python pipeline] -.->|exports catalogue and similarity files| R
```

Solid lines run today. Dashed lines are planned or unverified: the InsForge path has never run against InsForge, and the Python pipeline feeds the ranker through exported files, not at request time.

## 19. Authentication architecture

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as Next.js BFF
  participant P as Identity provider (InsForge)
  B->>S: GET /api/session (guest cookie, CSRF token)
  B->>S: POST /api/auth/otp/request {email} + CSRF
  S->>P: send one-time code (generic answer either way)
  B->>S: POST /api/auth/otp/verify {email, code} + CSRF
  S->>P: verify code
  P-->>S: user id (provider tokens discarded)
  S->>S: new random session id, store only its SHA-256; revoke any presented id; merge guest history
  S-->>B: Set-Cookie session (httpOnly, SameSite=Lax, Secure in production)
```

Google sign-in follows the PKCE pattern: the server asks the provider for an authorisation URL and a code verifier, keeps the verifier in a short-lived HMAC-signed httpOnly cookie scoped to the OAuth routes, and the callback exchanges the code with that verifier, so a code obtained by someone else cannot be used in a victim's browser. Shortcuts that were deliberately not taken: no fake session when the provider is unavailable (the routes answer 503), no development login in production (start-up refuses it), no provider token in the browser. **Status: implemented and tested against an injected fake provider (29 tests); not tested against the real provider.**

## 20. Frontend features

Home rails (popular, modern, classics, genres), a personalised For You feed with reason chips and a stable layout (new picks wait behind a pill), search with suggestions, mood and collection pages (rule-based and labelled so), Surprise Me, movie pages with similar titles, watchlist, ratings, watched history, hide with Undo, a profile and settings page with export and clear, a how-it-works page that reads its weights from the code, and an installable offline-capable shell. Posters come from branded fallbacks until licensed artwork exists; the pages say so rather than inventing images.

## 21. Backend structure

`proxy.ts` (per-request CSP nonce) -> route handlers wrapped by `handle` (request ids, uniform errors, redaction) -> guards (`writeContext`: origin, CSRF, rate limit; `requirePermission`: role matrix) -> services (feed, curation, flags) -> asynchronous data port -> SQLite reference or the InsForge adapter over `cm_*` SQL functions. Migrations 0001-0007 define the schema, row-level security, server functions, catalogue release year and retention/privacy export procedures. They have been tested locally with PGlite and **not applied to a live InsForge service**.

## 22. Admin panel

Thirteen sections (overview, catalogue, metadata sync, media health, analytics, users, privacy requests, feature flags, settings, health, models, audit log and roles). Each declares one permission, checked before any data is read; every response is an aggregate of real data or an honest empty state; mutations need role, CSRF, a rate limit and an audit entry; the erase action needs the typed word ERASE; feature flags change the feed and are tested for that effect.

## 23. Conclusion

The recommender is honest rather than impressive: it clearly beats content-only baselines, loses to popularity and to collaborative filtering, and the follow-up study shows why. The product around it is complete locally: privacy controls, role-gated administration, an installable shell and a large automated browser suite. What remains is external: connecting and verifying the cloud backend and sign-in, clearing the TMDB licence, and collecting the interaction data that would let the model use collaborative signal.


## 24. Catalogue identity consistency (implementation verified locally)

The MovieLens `ml-latest-small` catalogue includes 9,742 browsable titles, but persistence in the prepared PostgreSQL schema uses a TMDB-linked movie row. To avoid confusing two different identifiers, a deterministic mapping rule was added in the TypeScript catalogue layer and checked against the Python importer's actual output. Of the 9,742 films, **9,732 have a unique valid link**, **8 have no link**, and **2 share an ambiguous TMDB ID**. The affected records remain visible in search and discovery but are not eligible for watchlist/rating/feedback writes on a production-style backend. Unknown IDs return HTTP 404, while a known title with no stable persistent identity returns HTTP **409 `title_not_saveable`** with a human-readable explanation. The admin catalogue diagnostic presents the real counts. The implementation never guesses a missing identity or merges ambiguous films; a decision to unify them would require independent evidence. The test catalogue uses explicitly synthetic identifiers that remain separate from the real MovieLens data.

This is a data-integrity design choice rather than a recommendation accuracy result: offline ML evaluation still uses the original MovieLens catalogue. The updated contract and integration tests are described in `docs/architecture/FINAL LOCAL ENGINEERING HANDOFF.md`.
