"""Reproducible baseline training CLI.

    python -m training.train --data "../data/raw/ml-latest-small-download/ml-latest-small" --version 0.1.0

Run from the `machine-learning` directory. Writes `models/<version>/` with a manifest, quality report,
`similarity.pkl` ({tmdb_or_movie_id: [(neighbour_id, score), ...]}), Parquet exports and the fitted vectorisers.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import pickle
import platform
import time
from pathlib import Path

import numpy as np
import pandas as pd
import sklearn

from features.movielens import build_documents, load_movielens, quality_report
from features.similarity import SEED, fit_count, fit_tfidf, svd_vectors, top_k_neighbours


def sha256_dir(root: Path, names=("movies.csv", "ratings.csv", "tags.csv", "links.csv")) -> str:
    h = hashlib.sha256()
    for name in names:
        h.update(name.encode())
        h.update((root / name).read_bytes())
    return h.hexdigest()


def train(data_dir: Path, out_root: Path, version: str, k: int = 50, svd_dims: int = 128, vectoriser: str = "tfidf") -> Path:
    t0 = time.perf_counter()
    np.random.seed(SEED)
    data = load_movielens(data_dir)
    report = quality_report(data)
    docs = build_documents(data)

    tf_vec, x_tfidf = fit_tfidf(docs)
    ct_vec, x_count = fit_count(docs)
    x = x_tfidf if vectoriser == "tfidf" else x_count
    idx, score = top_k_neighbours(x, k=k)
    svd, z, var = svd_vectors(x_tfidf, n_components=svd_dims)

    movie_ids = data.movies["movie_id"].to_numpy()
    out = out_root / version
    out.mkdir(parents=True, exist_ok=True)

    rows = pd.DataFrame({
        "movie_id": np.repeat(movie_ids, idx.shape[1]),
        "neighbour_id": movie_ids[idx].ravel(),
        "score": score.ravel(),
        "rank": np.tile(np.arange(1, idx.shape[1] + 1, dtype=np.int16), len(movie_ids)),
    })
    rows.to_parquet(out / "movie_similarities.parquet", index=False)
    pd.DataFrame({"movie_id": movie_ids, "vec": list(z)}).to_parquet(out / "movie_features.parquet", index=False)
    sim_dict = {int(m): [(int(movie_ids[j]), float(s)) for j, s in zip(idx[i], score[i])] for i, m in enumerate(movie_ids)}
    with open(out / "similarity.pkl", "wb") as f:
        pickle.dump(sim_dict, f, protocol=4)
    with open(out / "vectorisers.pkl", "wb") as f:
        pickle.dump({"tfidf": tf_vec, "count": ct_vec, "svd": svd}, f, protocol=4)
    (out / "quality-report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")

    manifest = {
        "version": version,
        "created_utc": pd.Timestamp.now("UTC").isoformat(),
        "dataset": {"name": data_dir.name, "sha256": sha256_dir(data_dir), "licence": "GroupLens usage licence (non-commercial, cite Harper & Konstan 2015)"},
        "features": "MovieLens genres x3, user tags x2, title tokens, decade token. No TMDB features (licensing gate).",
        "params": {"vectoriser": vectoriser, "k": k, "svd_dims": svd.n_components, "seed": SEED,
                   "tfidf": {"sublinear_tf": True, "min_df": 2, "max_df": 0.6}},
        "tfidf_vocabulary_size": len(tf_vec.vocabulary_),
        "svd_explained_variance": var,
        "n_movies": int(len(movie_ids)),
        "environment": {"python": platform.python_version(), "sklearn": sklearn.__version__, "numpy": np.__version__},
        "train_seconds": round(time.perf_counter() - t0, 2),
    }
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return out


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--data", required=True, type=Path)
    p.add_argument("--out", type=Path, default=Path("models/artifacts"))
    p.add_argument("--version", default="0.1.0")
    p.add_argument("--k", type=int, default=50)
    p.add_argument("--svd-dims", type=int, default=128)
    p.add_argument("--vectoriser", choices=["tfidf", "count"], default="tfidf")
    a = p.parse_args()
    out = train(a.data, a.out, a.version, a.k, a.svd_dims, a.vectoriser)
    print(f"artifacts written to {out}")


if __name__ == "__main__":
    main()
