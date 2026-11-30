"""MovieLens loading, title/year/genre normalisation and content-document construction.

Only MovieLens-derived signals are used (title, year, genres, user tags). TMDB-derived
features are intentionally excluded until the TMDB licensing question is cleared (ADR-009).
"""
from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from pathlib import Path

import pandas as pd

_YEAR_RE = re.compile(r"\((\d{4})\)\s*$")
_ARTICLE_RE = re.compile(r"^(?P<main>.+?),\s*(?P<art>The|A|An|Le|La|Les|Il|Das|Der|Die|El|Los|Las)(?P<rest>\s*\(.*\))?$")
_TOKEN_RE = re.compile(r"[a-z0-9]+")
STOPWORDS = frozenset(
    "a an and are as at be but by for from has have in into is it its of on or that the this to was were with".split()
)


def normalise_title(raw: str) -> tuple[str, int | None]:
    """Return (clean title, release year) from a MovieLens title like 'Matrix, The (1999)'."""
    raw = unicodedata.normalize("NFKC", raw).strip()
    year_match = _YEAR_RE.search(raw)
    year = int(year_match.group(1)) if year_match else None
    title = _YEAR_RE.sub("", raw).strip()
    m = _ARTICLE_RE.match(title)
    if m:  # "Matrix, The" -> "The Matrix"; also handles "City of Lost Children, The (Cité ...)"
        title = f"{m.group('art')} {m.group('main')}{m.group('rest') or ''}".strip()
    return title, year


def parse_genres(raw: str) -> list[str]:
    if not isinstance(raw, str) or raw.strip() in {"", "(no genres listed)"}:
        return []
    return [g.strip() for g in raw.split("|") if g.strip()]


def tokenise(text: str) -> list[str]:
    text = unicodedata.normalize("NFKC", str(text)).lower()
    return [t for t in _TOKEN_RE.findall(text) if t not in STOPWORDS and len(t) > 1]


@dataclass(frozen=True)
class MovieLensData:
    movies: pd.DataFrame  # movie_id, title, year, genres(list), tmdb_id, imdb_id
    ratings: pd.DataFrame  # user_id, movie_id, rating, timestamp
    tags: pd.DataFrame  # user_id, movie_id, tag, timestamp


def load_movielens(root: Path) -> MovieLensData:
    root = Path(root)
    movies = pd.read_csv(root / "movies.csv").rename(columns={"movieId": "movie_id"})
    ratings = pd.read_csv(root / "ratings.csv").rename(columns={"userId": "user_id", "movieId": "movie_id"})
    tags = pd.read_csv(root / "tags.csv").rename(columns={"userId": "user_id", "movieId": "movie_id"})
    links = pd.read_csv(root / "links.csv").rename(columns={"movieId": "movie_id", "tmdbId": "tmdb_id", "imdbId": "imdb_id"})

    parsed = movies["title"].map(normalise_title)
    movies["clean_title"] = parsed.map(lambda p: p[0])
    movies["year"] = parsed.map(lambda p: p[1]).astype("Int64")
    movies["genres"] = movies["genres"].map(parse_genres)
    movies = movies.merge(links, on="movie_id", how="left")
    movies["tmdb_id"] = movies["tmdb_id"].astype("Int64")
    movies = movies.sort_values("movie_id").reset_index(drop=True)
    return MovieLensData(movies=movies, ratings=ratings, tags=tags)


def quality_report(data: MovieLensData) -> dict:
    """Dataset quality report: counts, missing values, duplicates."""
    m, r = data.movies, data.ratings
    dup_title_year = m.duplicated(subset=["clean_title", "year"], keep=False)
    return {
        "movies": int(len(m)),
        "ratings": int(len(r)),
        "users": int(r["user_id"].nunique()),
        "tag_applications": int(len(data.tags)),
        "movies_missing_year": int(m["year"].isna().sum()),
        "movies_no_genres": int(m["genres"].map(len).eq(0).sum()),
        "movies_missing_tmdb_id": int(m["tmdb_id"].isna().sum()),
        "duplicate_tmdb_ids": int(m["tmdb_id"].dropna().duplicated().sum()),
        "duplicate_title_year_rows": int(dup_title_year.sum()),
        "ratings_orphan_movie": int((~r["movie_id"].isin(m["movie_id"])).sum()),
        "ratings_duplicates": int(r.duplicated(subset=["user_id", "movie_id"]).sum()),
        "rating_min": float(r["rating"].min()),
        "rating_max": float(r["rating"].max()),
        "movies_with_zero_ratings": int((~m["movie_id"].isin(r["movie_id"])).sum()),
        "year_min": int(m["year"].min()),
        "year_max": int(m["year"].max()),
    }


def build_documents(data: MovieLensData, genre_weight: int = 3, tag_weight: int = 2, use_tags: bool = True,
                    use_title: bool = True) -> list[str]:
    """One whitespace-joined token document per movie, aligned to data.movies row order."""
    tag_tokens: dict[int, list[str]] = {}
    if use_tags and len(data.tags):
        for movie_id, tag in zip(data.tags["movie_id"], data.tags["tag"].astype(str)):
            tag_tokens.setdefault(int(movie_id), []).extend(tokenise(tag))

    docs: list[str] = []
    for row in data.movies.itertuples(index=False):
        toks: list[str] = []
        genre_toks = ["genre_" + re.sub(r"[^a-z0-9]+", "", g.lower()) for g in row.genres]
        toks += genre_toks * genre_weight
        toks += tag_tokens.get(int(row.movie_id), []) * tag_weight
        if use_title:
            toks += ["t_" + t for t in tokenise(row.clean_title)]
        if pd.notna(row.year):
            toks.append(f"decade_{int(row.year) // 10 * 10}")
        docs.append(" ".join(toks))
    return docs
