"""Unit tests for the CineMatch ML pipeline (synthetic fixtures; real-data smoke test is skipped if absent)."""
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from evaluation import metrics as M
from evaluation.rankers import (Catalogue, HybridConfig, HybridRanker, compute_priors, event_weights,
                                interest_vectors, mmr_rerank)
from evaluation.split import temporal_split
from features.movielens import normalise_title, parse_genres, tokenise
from features.similarity import fit_tfidf, top_k_neighbours

DOCS = ["genre_scifi genre_scifi t_matrix", "genre_scifi t_matrix t_reloaded", "genre_romance genre_comedy t_love",
        "genre_romance t_love t_story", "genre_thriller genre_crime t_heist", "genre_thriller t_heist t_night"]


def _cat():
    _, x = fit_tfidf(DOCS, min_df=1, max_df=1.0)
    return Catalogue(np.arange(1, 7), np.array([1999, 2003, 1995, 2005, 2001, 2010], float), x, x)


def test_title_normalisation():
    assert normalise_title("Matrix, The (1999)") == ("The Matrix", 1999)
    assert normalise_title("Toy Story (1995)") == ("Toy Story", 1995)
    assert normalise_title("Unknown Title") == ("Unknown Title", None)
    assert normalise_title("City of Lost Children, The (Cité des enfants perdus, La) (1995)")[1] == 1995


def test_genres_and_tokens():
    assert parse_genres("Action|Sci-Fi") == ["Action", "Sci-Fi"]
    assert parse_genres("(no genres listed)") == []
    assert tokenise("The Dark-Knight!") == ["dark", "knight"]


def test_cosine_neighbours_deterministic_and_exclude_self():
    cat = _cat()
    i1, s1 = top_k_neighbours(cat.x_tfidf, k=3)
    i2, s2 = top_k_neighbours(cat.x_tfidf, k=3)
    assert (i1 == i2).all() and np.allclose(s1, s2)
    assert all(r not in i1[r] for r in range(6))
    assert i1[0][0] == 1  # the two sci-fi/matrix docs are mutual nearest neighbours
    assert (np.diff(s1, axis=1) <= 1e-6).all()  # sorted descending


def test_metrics_known_values():
    assert M.precision_at_k([1, 2, 3], {1, 3}, 2) == 0.5
    assert M.recall_at_k([1, 2, 3], {1, 3}, 3) == 1.0
    assert M.ndcg_at_k([1, 2], {1}, 2) == pytest.approx(1.0)
    assert M.ndcg_at_k([2, 1], {1}, 2) == pytest.approx(1 / np.log2(3))
    assert M.hit_rate_at_k([5, 6], {1}, 2) == 0.0
    assert M.catalogue_coverage([[1, 2], [2, 3]], 10, 2) == 0.3


def _ratings():
    rows = []
    for u in (1, 2):
        for t in range(20):
            rows.append((u, (t % 6) + 1 + 100 * 0, 4.5 if t % 2 == 0 else 2.0, 1000 + t * 10 + u))
    return pd.DataFrame(rows, columns=["user_id", "movie_id", "rating", "timestamp"]).drop_duplicates(["user_id", "movie_id"])


def test_temporal_split_no_leakage():
    r = pd.DataFrame({"user_id": 1, "movie_id": range(1, 31), "rating": 4.5, "timestamp": np.arange(30) * 60 + 1000})
    sp = temporal_split(r, min_positives=10)
    assert sp.train["timestamp"].max() < sp.val["timestamp"].min() < sp.test["timestamp"].min()
    assert len(sp.train) == 21 and len(sp.val) == 3 and len(sp.test) == 6
    assert not set(sp.train.movie_id) & set(sp.test.movie_id)


def test_priors_use_train_only():
    cat = _cat()
    train = pd.DataFrame({"user_id": [1, 1, 2], "movie_id": [1, 2, 1], "rating": [5, 4, 4], "timestamp": [1, 2, 3]})
    p = compute_priors(train, cat)
    assert p.pos_count[0] == 2 and p.pos_count[5] == 0
    assert p.pop_share.sum() == pytest.approx(1.0)


def test_event_weights_match_spec():
    assert event_weights(np.array([0.5, 5.0])) == pytest.approx([-3.0, 3.0])


def test_interest_vector_sign_and_recency():
    cat = _cat()
    items = np.array([0, 4])  # liked scifi, disliked thriller
    up, un = interest_vectors(items, np.array([5.0, 0.5]), np.array([1.0, 2.0]), cat.x_tfidf)
    assert (cat.x_tfidf @ up)[1] > (cat.x_tfidf @ up)[5]
    assert (cat.x_tfidf @ un)[5] > (cat.x_tfidf @ un)[1]
    # order decay: old like of scifi vs newest like of romance -> romance should dominate
    up2, _ = interest_vectors(np.array([0, 2]), np.array([5.0, 5.0]), np.array([1.0, 2.0]), cat.x_tfidf, order_decay=0.1)
    s = np.asarray(cat.x_tfidf @ up2).ravel()
    assert s[3] > s[1]


def test_hybrid_ranker_excludes_seen_and_is_deterministic():
    cat = _cat()
    train = pd.DataFrame({"user_id": [1] * 3, "movie_id": [1, 2, 3], "rating": [5, 5, 1], "timestamp": [1, 2, 3]})
    pri = compute_priors(train, cat)
    rk = HybridRanker(cat, pri, HybridConfig(w_pop=0.0))
    seen = np.array([0, 1, 2])
    a = rk.rank(train, seen, 3)
    assert a == rk.rank(train, seen, 3)
    assert not set(a) & set(seen.tolist())


def test_cold_user_falls_back_to_popularity():
    cat = _cat()
    train = pd.DataFrame({"user_id": [2, 3, 4], "movie_id": [5, 5, 5], "rating": [5, 5, 5], "timestamp": [1, 2, 3]})
    pri = compute_priors(train, cat)
    rk = HybridRanker(cat, pri, HybridConfig())
    empty = train.iloc[0:0].assign(user_id=pd.Series(dtype=int))
    top = rk.rank(pd.DataFrame({"user_id": [9], "movie_id": [1], "rating": [4.0], "timestamp": [5]}), np.array([0]), 1)
    assert top == [4]  # only popular item (movie 5) wins when the user has too little history


def test_mmr_no_duplicates_and_increases_diversity():
    cat = _cat()
    scores = np.array([1.0, 0.99, 0.5, 0.4, 0.98, 0.1])
    plain = list(np.argsort(-scores)[:3])
    div = mmr_rerank(scores, cat.x_tfidf, 0.5, 3, pool=6)
    assert len(set(div)) == 3
    assert M.intra_list_diversity(div, cat.x_tfidf, 3) >= M.intra_list_diversity(plain, cat.x_tfidf, 3)


DATA = Path(__file__).resolve().parents[2] / "data/raw/ml-latest-small-download/ml-latest-small"


@pytest.mark.skipif(not DATA.exists(), reason="MovieLens not downloaded")
def test_real_data_quality_and_training_reproducible(tmp_path):
    from features.movielens import load_movielens, quality_report
    from training.train import train
    q = quality_report(load_movielens(DATA))
    assert q["movies"] == 9742 and q["ratings_orphan_movie"] == 0 and q["ratings_duplicates"] == 0
    a = train(DATA, tmp_path / "a", "t", k=10)
    b = train(DATA, tmp_path / "b", "t", k=10)
    pa = pd.read_parquet(a / "movie_similarities.parquet")
    pb = pd.read_parquet(b / "movie_similarities.parquet")
    pd.testing.assert_frame_equal(pa, pb)
    assert (pa["movie_id"] != pa["neighbour_id"]).all()


# ---------------------------------------------------------------- methodology guards (no score is asserted)
import json  # noqa: E402

RESULTS = Path(__file__).resolve().parents[2] / "docs/academic-report/results/evaluation-results.json"


@pytest.mark.skipif(not DATA.exists(), reason="MovieLens not downloaded")
def test_real_data_split_has_no_temporal_leakage_for_every_user():
    from features.movielens import load_movielens
    sp = temporal_split(load_movielens(DATA).ratings)
    last_train = sp.train.groupby("user_id")["timestamp"].max()
    first_val = sp.val.groupby("user_id")["timestamp"].min()
    last_val = sp.val.groupby("user_id")["timestamp"].max()
    first_test = sp.test.groupby("user_id")["timestamp"].min()
    assert (last_train.reindex(first_val.index) <= first_val).all()
    assert (last_val.reindex(first_test.index).fillna(0) <= first_test).all()
    assert not (set(zip(sp.train.user_id, sp.train.movie_id)) & set(zip(sp.test.user_id, sp.test.movie_id)))
    assert len(sp.users) == 579


@pytest.mark.skipif(not RESULTS.exists(), reason="evaluation not run")
def test_evaluation_report_is_internally_consistent_and_honest():
    r = json.loads(RESULTS.read_text(encoding="utf-8"))
    assert r["protocol"]["seed"] == 42 and r["protocol"]["split"] == "per-user temporal 70/10/20"
    # the hybrid configuration must be the validation winner (selection on validation, not test)
    top = r["validation_grid_top5"][0]["config"]
    c = r["selected_hybrid_config"]
    assert f"od{c['order_decay']}" in top and f"pop{c['w_pop']}" in top and f"tau{c['tau_hours']}" in top
    for name, s in r["test_results"].items():
        for k in ("P@10", "R@10", "NDCG@10"):
            m = s[k]
            assert 0.0 <= m["mean"] <= 1.0 and m["ci95"][0] <= m["mean"] <= m["ci95"][1], (name, k)
        assert 0.0 <= s["coverage@10"] <= 1.0
    # every comparison baseline required by the specification is reported
    for required in ("Random", "Most popular (train)", "Bayesian top-rated (train)", "TF-IDF cosine, mean of liked", "User-kNN CF (comparator)"):
        assert required in r["test_results"]
