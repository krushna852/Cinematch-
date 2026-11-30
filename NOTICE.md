# Notices and attribution

CineMatch AI is a film-discovery application. It recommends films; it does not stream, host or sell them.

## Data and artwork sources

| Source | Used for | Terms |
|---|---|---|
| **MovieLens** (GroupLens Research, University of Minnesota) | Film catalogue, community ratings, tags and the recommendation model | F. Maxwell Harper and Joseph A. Konstan. 2015. *The MovieLens Datasets: History and Context.* ACM Transactions on Interactive Intelligent Systems 5(4): 19:1-19:19. https://doi.org/10.1145/2827872. The data may be used for non-commercial research and education and **may not be redistributed** without separate permission from GroupLens, so it is not included in this archive. See `docs/DATA_SETUP.md` for the reproducible download. GroupLens and the University of Minnesota do not endorse this project. |
| **Wikidata** | Recently released titles and release dates | Facts released under CC0 1.0. |
| **Wikimedia Commons** | Optional per-film photographs on recent-release pages | Each file keeps its own licence; the credit, author and licence link are shown beside the image. Only files whose licence was machine-verified are displayed. |
| **Trakt** | Trending films, search, community ratings, posters and banners | Accessed through the project's own gateway function using the owner's Trakt API client. Artwork is fetched and cached by the server; browsers never contact Trakt. CineMatch AI uses Trakt but is not endorsed or certified by Trakt. Use is subject to the [Trakt API Use Policy](https://developer.trakt.tv/docs/api-use-policy) (read 26 Nov 2026: free Standard access permits public discovery features such as trending and search; images must be cached by the app, never hotlinked; Trakt data must not be mirrored or redistributed and may not be kept after the integration ends). Re-check the policy before launching. |

The application does **not** use the TMDB API, TMDB images or JustWatch data and is not endorsed or certified by TMDB.

## Software and fonts

Next.js, React, Tailwind CSS, Zod, Motion, Lucide icons (ISC), and the Inter and Sora typefaces (SIL Open Font License 1.1) are used under their respective open-source licences. Their full licence texts are available in the corresponding npm packages after `npm ci`. Python dependencies (NumPy, pandas, SciPy, scikit-learn, RapidFuzz, PyArrow) are listed with exact versions in `machine-learning/requirements.txt`.

## Authorship and licence of this source code

CineMatch AI was developed as a B.Sc. Data Science capstone project. The project owner has not attached an open-source licence to this archive; unless the owner states otherwise in writing, the source is provided for evaluation, study and local use by the recipient, and all rights are reserved by the author. Third-party components keep their own licences as listed above.
