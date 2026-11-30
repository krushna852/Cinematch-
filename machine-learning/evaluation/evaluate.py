"""Offline experiment: baselines vs hybrid ranking on a per-user temporal split.

    python -m evaluation.evaluate --data ../data/raw/ml-latest-small-download/ml-latest-small --out ../docs/academic-report/results

Selection protocol: configurations are tuned on the VALIDATION window (history = train, target = val);
the chosen configuration is then reported once on the TEST window (history = train + val).
"""
from __future__ import annotations

import argparse
import itertools
import json
import time
from pathlib import Path

import numpy as np
import pandas as pd

from evaluation import metrics as M
from evaluation.rankers import (BayesianRanker, Catalogue, ContentMeanRanker, HybridConfig, HybridRanker,
                                PopularityRanker, RandomRanker, Ranker, UserKNNRanker, compute_priors)
from evaluation.split import POSITIVE_THRESHOLD, temporal_split
from evaluation.charts import bar_chart_svg, line_chart_svg
from features.movielens import build_documents, load_movielens
from features.similarity import fit_count, fit_tfidf

KS = (10, 20)


def build_catalogue(data) -> Catalogue:
    docs = build_documents(data)
    _, xt = fit_tfidf(docs)
    _, xc = fit_count(docs)
    years = data.movies["year"].astype(float).to_numpy()
    return Catalogue(data.movies["movie_id"].to_numpy(), years, xt, xc)


def _history_arrays(df: pd.DataFrame, cat: Catalogue):
    return df["movie_id"].map(cat.row_of).to_numpy()


def evaluate_ranker(ranker: Ranker, users, hist_by_user, target_by_user, cat: Catalogue, priors, truncate: int | None = None):
    per_user = {f"{m}@{k}": [] for m in ("P", "R", "NDCG", "HIT") for k in KS}
    lists10, ild, nov, lat = [], [], [], []
    n_eval = 0
    for u in users:
        target = target_by_user.get(u)
        hist = hist_by_user[u]
        if truncate is not None:
            hist = hist.sort_values(["timestamp", "movie_id"], kind="mergesort").head(truncate)
        if target is None or len(target) == 0:
            continue
        rel = set(int(i) for i in _history_arrays(target, cat))
        seen = _history_arrays(hist_by_user[u], cat)  # always exclude everything the user has already seen
        t0 = time.perf_counter()
        ranked = ranker.rank(hist, seen, max(KS))
        lat.append((time.perf_counter() - t0) * 1000)
        if not ranked:
            ranked = []
        n_eval += 1
        for k in KS:
            per_user[f"P@{k}"].append(M.precision_at_k(ranked, rel, k))
            per_user[f"R@{k}"].append(M.recall_at_k(ranked, rel, k))
            per_user[f"NDCG@{k}"].append(M.ndcg_at_k(ranked, rel, k))
            per_user[f"HIT@{k}"].append(M.hit_rate_at_k(ranked, rel, k))
        lists10.append(ranked[:10])
        if len(ranked) >= 2:
            ild.append(M.intra_list_diversity(ranked, cat.x_tfidf, 10))
            nov.append(M.novelty(ranked, priors.pop_share, 10))
    out = {"n_users": n_eval}
    for key, vals in per_user.items():
        arr = np.asarray(vals)
        lo, hi = M.bootstrap_ci(arr)
        out[key] = {"mean": float(arr.mean()) if len(arr) else 0.0, "ci95": [lo, hi]}
    out["coverage@10"] = M.catalogue_coverage(lists10, cat.n, 10)
    out["diversity_ild@10"] = float(np.mean(ild)) if ild else 0.0
    out["novelty@10"] = float(np.mean(nov)) if nov else 0.0
    out["latency_ms_p50"] = float(np.percentile(lat, 50)) if lat else 0.0
    out["latency_ms_p95"] = float(np.percentile(lat, 95)) if lat else 0.0
    out["_per_user_ndcg10"] = per_user["NDCG@10"]
    return out


def positives_by_user(df):
    p = df[df["rating"] >= POSITIVE_THRESHOLD]
    return {int(u): g for u, g in p.groupby("user_id")}


def run(data_dir: Path, out_dir: Path) -> dict:
    data = load_movielens(data_dir)
    cat = build_catalogue(data)
    sp = temporal_split(data.ratings)
    users = sp.users
    priors = compute_priors(sp.train, cat)  # TRAIN window only
    by_user = lambda df: {int(u): g for u, g in df.groupby("user_id")}
    train_u, val_u = by_user(sp.train), by_user(sp.val)
    trainval_u = by_user(pd.concat([sp.train, sp.val]))
    val_t, test_t = positives_by_user(sp.val), positives_by_user(sp.test)
    empty = sp.train.iloc[0:0]
    train_u = {u: train_u.get(u, empty) for u in users}
    trainval_u = {u: trainval_u.get(u, empty) for u in users}
    t_start = time.perf_counter()

    # ---------------- validation grid (hybrid) ----------------
    grid = []
    for w_neg, w_pop, w_rec, od, tau in itertools.product((0.0, 0.25), (0.0, 0.05, 0.10, 0.20), (0.0, 0.05),
                                                           (1.0, 0.97, 0.9), (None, 72.0)):
        grid.append(HybridConfig(w_neg=w_neg, w_pop=w_pop, w_rec=w_rec, order_decay=od, tau_hours=tau))
    grid_rows = []
    for cfg in grid:
        r = evaluate_ranker(HybridRanker(cat, priors, cfg), users, train_u, val_t, cat, priors)
        grid_rows.append({"config": cfg.label(), "ndcg@10": r["NDCG@10"]["mean"], "p@10": r["P@10"]["mean"],
                          "recall@10": r["R@10"]["mean"], "n_users": r["n_users"]})
    grid_df = pd.DataFrame(grid_rows).sort_values("ndcg@10", ascending=False, kind="mergesort")
    best_cfg = grid[[g.label() for g in grid].index(grid_df.iloc[0]["config"])]

    # MMR lambda tuned on validation too (diversity vs accuracy)
    mmr_rows = []
    for lam in (0.5, 0.7, 0.85, 1.0):
        cfg = HybridConfig(**{**best_cfg.__dict__, "mmr_lambda": lam})
        r = evaluate_ranker(HybridRanker(cat, priors, cfg), users, train_u, val_t, cat, priors)
        mmr_rows.append({"lambda": lam, "ndcg@10": r["NDCG@10"]["mean"], "ild@10": r["diversity_ild@10"]})
    best_mmr = HybridConfig(**{**best_cfg.__dict__, "mmr_lambda": 0.7})  # spec default; report all lambdas

    # ---------------- test evaluation ----------------
    systems: dict[str, Ranker] = {
        "Random": RandomRanker(cat),
        "Most popular (train)": PopularityRanker(priors),
        "Bayesian top-rated (train)": BayesianRanker(priors),
        "Count-cosine, mean of liked (PDF baseline)": ContentMeanRanker(cat.x_count, cat, "Count-cosine"),
        "TF-IDF cosine, mean of liked": ContentMeanRanker(cat.x_tfidf, cat, "TF-IDF cosine"),
        "TF-IDF + interest vector (no pop/rec/neg)": HybridRanker(cat, priors, HybridConfig(w_neg=0, w_pop=0, w_rec=0, order_decay=1.0)),
        "Hybrid (tuned on validation)": HybridRanker(cat, priors, best_cfg),
        "Hybrid + MMR (lambda 0.7)": HybridRanker(cat, priors, best_mmr),
        "User-kNN CF (comparator)": UserKNNRanker(sp.train, cat),
    }
    results = {}
    for name, rk in systems.items():
        results[name] = evaluate_ranker(rk, users, trainval_u, test_t, cat, priors)

    # ---------------- ablations on test (hybrid) ----------------
    ablations = {}
    for label, patch in {
        "full hybrid (tuned)": {},
        "no negative feedback": {"w_neg": 0.0},
        "no popularity prior": {"w_pop": 0.0},
        "no recency": {"w_rec": 0.0},
        "no decay": {"order_decay": 1.0, "tau_hours": None},
        "order decay 0.9": {"order_decay": 0.9},
        "time decay tau=24h": {"tau_hours": 24.0},
        "time decay tau=168h": {"tau_hours": 168.0},
    }.items():
        cfg = HybridConfig(**{**best_cfg.__dict__, **patch})
        r = evaluate_ranker(HybridRanker(cat, priors, cfg), users, trainval_u, test_t, cat, priors)
        ablations[label] = {"ndcg@10": r["NDCG@10"]["mean"], "p@10": r["P@10"]["mean"]}

    # ---------------- cold start (history truncated to first n train events) ----------------
    cold = {}
    for n in (1, 3, 5):
        row = {}
        for name in ("Most popular (train)", "TF-IDF cosine, mean of liked", "Hybrid (tuned on validation)"):
            r = evaluate_ranker(systems[name], users, train_u, val_t, cat, priors, truncate=n)
            row[name] = {"ndcg@10": r["NDCG@10"]["mean"], "n_users": r["n_users"]}
        cold[f"first_{n}_events"] = row

    # paired difference hybrid - tfidf baseline (per-user NDCG@10, bootstrap)
    a = np.asarray(results["Hybrid (tuned on validation)"]["_per_user_ndcg10"])
    b = np.asarray(results["TF-IDF cosine, mean of liked"]["_per_user_ndcg10"])
    paired = {"mean_diff": float((a - b).mean()), "ci95": list(M.bootstrap_ci(a - b))}
    for r in results.values():
        r.pop("_per_user_ndcg10", None)

    summary = {
        "dataset": data_dir.name,
        "protocol": {"positive_threshold": POSITIVE_THRESHOLD, "min_positives": 10,
                     "split": "per-user temporal 70/10/20", "eligible_users": len(users),
                     "train_rows": int(len(sp.train)), "val_rows": int(len(sp.val)), "test_rows": int(len(sp.test)),
                     "candidates": "full catalogue minus user history", "seed": 42,
                     "caveat": "MovieLens ratings are used as proxy for clicks; popularity priors use all users' train window."},
        "selected_hybrid_config": best_cfg.__dict__,
        "validation_grid_top5": grid_df.head(5).to_dict("records"),
        "validation_grid_size": len(grid),
        "mmr_lambda_validation": mmr_rows,
        "test_results": results,
        "ablations_test": ablations,
        "cold_start_validation": cold,
        "paired_hybrid_vs_tfidf_ndcg10": paired,
        "runtime_seconds": round(time.perf_counter() - t_start, 1),
    }
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "evaluation-results.json").write_text(json.dumps(summary, indent=2, default=float), encoding="utf-8")
    grid_df.to_csv(out_dir / "validation-grid.csv", index=False)
    names = list(results)
    (out_dir / "chart-ndcg10.svg").write_text(bar_chart_svg(
        "NDCG@10 by system (test, per-user temporal split)", names, [results[n]["NDCG@10"]["mean"] for n in names],
        errors=[results[n]["NDCG@10"]["ci95"] for n in names]))
    (out_dir / "chart-coverage-vs-ndcg.svg").write_text(bar_chart_svg(
        "Catalogue coverage@10 by system", names, [results[n]["coverage@10"] for n in names]))
    (out_dir / "chart-ndcg-k.svg").write_text(line_chart_svg(
        "NDCG@K", [10, 20], {n: [results[n]["NDCG@10"]["mean"], results[n]["NDCG@20"]["mean"]] for n in names}))
    return summary


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--data", required=True, type=Path)
    p.add_argument("--out", required=True, type=Path)
    a = p.parse_args()
    s = run(a.data, a.out)
    for n, r in s["test_results"].items():
        print(f"{n:48s} NDCG@10={r['NDCG@10']['mean']:.4f}  P@10={r['P@10']['mean']:.4f}  cov={r['coverage@10']:.3f}  ild={r['diversity_ild@10']:.3f}")


if __name__ == "__main__":
    main()
