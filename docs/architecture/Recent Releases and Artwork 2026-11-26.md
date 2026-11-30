# CineMatch AI — Recent Releases and Autoplay (2026-11-26)

## Scope and evidence

The MovieLens ml-latest-small recommender is historical; calling its titles "latest 2026 movies" would be misleading. The homepage now has a separate, independently sourced **Recent releases** discovery feed. Its movie IDs are Wikidata **Q identifiers**, never MovieLens integer movie IDs; no guest watchlist/rating/event actions are silently attached to them.

- Source: Wikidata public SPARQL read API and entity claims (CC0 factual data). Film condition `instance of film`, English label, listed release date within the last **120 days**, at least four Wikidata sitelinks. Candidate films whose earliest recorded release year is before the **previous calendar year** are excluded to prevent vintage restorations from being presented as new productions. Regional release dates may vary; the displayed date is labelled **Release date listed by Wikidata**, not a verified India premiere, box-office ranking or streaming premiere.
- Manual reproducible snapshot refresh: `D:\CineMatch AI\.tools\node24\node.exe D:\CineMatch AI\scripts\refresh-latest-wikidata.mjs`. This contacts public Wikimedia **read endpoints only**, generates `apps/web-app/src/lib/latest/initial.json` and never overwrites it when validation fails. **No automatic background service** is created. Snapshot stays eligible to render immediately for **48 hours**, with its timestamp displayed; older snapshots are not mislabelled as live.
- Current snapshot generated 2026-11-25 UTC, containing **18 distinct Wikidata-referenced films**, each with genuine Wikidata Q ID, English title, a listed date and direct source link. Never edit these to fabricate movie releases.
- Public `GET /api/latest` refreshes the feed: cache success for six hours, unavailable state for 15 minutes. Film details live at `/latest/Q...`, with links to Wikidata and explicit notice that unverified plots, cast, credits, ratings and streams are not supplied. Live feed and static snapshot can be temporarily unavailable independently; the homepage falls back to featured MovieLens classics with an accurate label.
- Auto-sliding hero: every **6.5 seconds**, user Play/Pause, Next/Previous, automatic pause while hovered or focused or tab hidden, respects `prefers-reduced-motion` unless explicitly overridden. Automatic transitions are silent to screen readers; a visually hidden `role=status` line announces `Showing N of M: title` only after manual Previous/Next. The countdown restarts after every slide change, so a click is never followed by an instant automatic advance (fake-clock tests in `use-autoplay-slides.dom.test.tsx`). No background timers run when the component unmounts.

## Actual images — legal and technical gate

TMDB's general free noncommercial API terms do **not** imply permitted use in a machine-learning or AI-based application. That restriction remains unresolved for CineMatch. Consequently no TMDB data/image request, alternative unlicensed poster scrape, or auto-enable token action was performed.

The optional Commons artwork path is **not a shortcut for official Hollywood/Bollywood poster rights**:

1. Use Wikidata's P18 value only as a candidate Wikimedia Commons filename.
2. Query Commons `imageinfo` with `extmetadata` (license + attribution fields), at most 8 candidates per refresh.
3. Allow only valid HTTPS Wikimedia image and file-page hosts (no userinfo, no look-alike hosts) with an anchored free license name (CC0, CC BY, CC BY-SA, public domain) and an https license URL on creativecommons.org/commons. Files flagged `NonFree`, or carrying any Commons `Restrictions` value (trademark, personality, insignia), are rejected. Logic lives in `src/lib/latest/commons.ts` with `commons.test.ts`.
4. Display file-description page/attribution and license link beside any rendered image.
5. A missing image, missing license, non-free/fair-use/unknown license, error, or failed image request falls back to **original CineMatch illustration**. No fabricated movie stills.
6. Server-side lookups and file metadata are cached. No new API keys or paid services required.

Even a Commons file's machine-readable claim does not guarantee that all trademark/publicity or underlying content rights have been cleared; review any disputed film artwork manually. **Complete official poster coverage requires explicit permission from a suitable rightsholder/licensor.**

## Important distinctions

- "Recently released" is a **date-based, community-sourced discovery list**, not a personalized AI ranking, a trending chart, an India-only cinema schedule or an exhaustive worldwide film release database.
- CineMatch's existing MovieLens recommender continues to use its unchanged training and evaluation artifacts, with no artificial recent-release ratings.
- Refresh command is manual by design. The UI may update from the public read API when opened, but no daemon, cron, Docker container, third-party account or charge was created.
- API keys: **none** for Wikidata/Commons. OMDb free keys are optional but don't guarantee reusable film artwork and are not necessary here. TMDB remains disabled until written AI/ML use clearance, even if a free key is issued.

## Validation

See `Testing Status.md` for exact TypeScript, lint, unit tests, cross-browser E2E, release integrity and live API availability checks. Test fixtures with `TEST:` movie titles exist **only in Playwright route mocks**, not in the production snapshot.

## User-facing next enhancements (not falsely claimed complete)

After licensing approval: official licensed poster/backdrop, cast, runtime, overview and trailers; region/language filters; verified in-theatres versus streaming labels; an editorial popularity source; full ML model retraining only when a suitable legally licensed dataset and evaluated model are available.

## Recorded verification (final targeted runs)

- Wikimedia public-source snapshot refresh: **18** sourced film Q IDs/dates.
- Node/Next TypeScript, ESLint and production build: **passed**.
- Vitest **247/247**; Python **32/32**.
- One uninterrupted targeted Playwright run spanning Chromium, Firefox and WebKit for recent films, autoplay, pause and reduced motion: **9/9 passed**.
- Existing Chromium public-pages suite: **18/18 passed** (separate run).
- Manual desktop homepage/latest-details image capture and visual inspection: **passed**, with the original CineMatch fallback clearly marked; it does not imply actual official movie-still availability.
- Repackaged standalone release **2292 files**; 9/9 local HTTP smoke, 0 manifest hash mismatches, 0 secret or private database files; test server stopped.
- The complete 815-case cross-browser suite has **not** been rerun in one uninterrupted run after the new feature.

## Update (final master-prompt run, 2026-11-26)

- **Date precision.** Wikidata's SPARQL `wdt:` values drop precision: a month-only release (observed live: Q135454893, precision 10) would have shown as "1 Nov". `classifyReleaseDate`/`applyReleaseVerification` (shared by the app and `scripts/refresh-latest-wikidata.mjs`, via `types.ts`) read precision from the `wbgetentities` claims the app already fetches; month-only titles carry `datePrecision: "month"` and display as "Nov 2026"; dates no statement supports are dropped. A `psv:`-based SPARQL query was tried and rejected because it exceeded 30 s.
- **Data-quality report:** `node scripts/latest-data-quality.mjs [--online]` (age, duplicates, nulls, id/link/date checks, sampled ids; `--online` re-verifies against Wikidata). Read-only.
- **Snapshot** regenerated 2026-11-26 (18 items). Refresh script now retries with backoff.
- **Least privilege:** `image.tmdb.org` removed from the CSP and `next.config.ts` image hosts (TMDB stays a closed gate). Credits page and footer no longer claim TMDB/JustWatch use.
- Rail images below the hero are lazy; only the hero poster is eager.
