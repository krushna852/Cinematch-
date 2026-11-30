"""Export the dev catalogue consumed by the Next.js local adapter and the TypeScript ranker.

    python -m training.export_dev_catalog --data <ml-latest-small dir> --out ../data/processed/dev-catalog

Output is derived from MovieLens (non-commercial licence) and is git-ignored. It contains REAL MovieLens
titles/genres/aggregate ratings and the model's sparse TF-IDF matrix + top-K neighbours. No posters or TMDB data.
"""
from __future__ import annotations

import argparse
import json
from collections import Counter
from pathlib import Path

import pandas as pd

from features.movielens import build_documents, load_movielens
from features.similarity import fit_tfidf, top_k_neighbours


def export(data_dir: Path, out: Path, k: int = 20) -> dict:
    data = load_movielens(data_dir)
    docs = build_documents(data)
    _, x = fit_tfidf(docs)
    idx, score = top_k_neighbours(x, k=k)
    ids = data.movies["movie_id"].to_numpy()
    agg = data.ratings.groupby("movie_id")["rating"].agg(["mean", "count"])
    # Real MovieLens community details; no TMDB or unlicensed metadata involved.
    histograms: dict[int, list[int]] = {}
    for movie_id, rating in zip(data.ratings["movie_id"], data.ratings["rating"]):
        bucket = int(round(float(rating) * 2)) - 1
        if 0 <= bucket < 10:
            histograms.setdefault(int(movie_id), [0] * 10)[bucket] += 1
    community_tags: dict[int, Counter[str]] = {}
    for movie_id, raw_tag in zip(data.tags["movie_id"], data.tags["tag"]):
        tag = str(raw_tag).strip()
        if 2 <= len(tag) <= 38 and tag.isprintable() and tag.lower() != "nan":
            community_tags.setdefault(int(movie_id), Counter())[tag] += 1
    movies = []
    for r in data.movies.itertuples(index=False):
        a = agg.loc[r.movie_id] if r.movie_id in agg.index else None
        movies.append({
            "id": int(r.movie_id), "title": r.clean_title, "year": _int_or_none(r.year),
            "genres": list(r.genres), "tmdbId": _int_or_none(r.tmdb_id),
            "avgRating": None if a is None else round(float(a["mean"]), 3), "ratingCount": 0 if a is None else int(a["count"]),
            "imdbId": _int_or_none(r.imdb_id),
            "ratingHistogram": histograms.get(int(r.movie_id), [0] * 10),
            "communityTags": [tag for tag, _ in sorted(community_tags.get(int(r.movie_id), Counter()).items(), key=lambda kv: (-kv[1], kv[0].casefold()))[:6]],
        })
    out.mkdir(parents=True, exist_ok=True)
    (out / "movies.json").write_text(json.dumps(movies, ensure_ascii=False), encoding="utf-8")
    (out / "tfidf-csr.json").write_text(json.dumps({
        "ids": [int(i) for i in ids], "nCols": int(x.shape[1]),
        "indptr": x.indptr.tolist(), "indices": x.indices.tolist(), "data": [round(float(v), 6) for v in x.data]}), encoding="utf-8")
    (out / "neighbours.json").write_text(json.dumps({
        str(int(ids[i])): [[int(ids[j]), round(float(s), 5)] for j, s in zip(idx[i], score[i])] for i in range(len(ids))}), encoding="utf-8")
    meta = {"movies": len(movies), "nnz": int(x.nnz), "k": k, "source": data_dir.name}
    (out / "meta.json").write_text(json.dumps(meta), encoding="utf-8")
    return meta


def _int_or_none(v):
    return None if pd.isna(v) else int(v)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--data", required=True, type=Path)
    p.add_argument("--out", required=True, type=Path)
    a = p.parse_args()
    print(export(a.data, a.out))


if __name__ == "__main__":
    main()
