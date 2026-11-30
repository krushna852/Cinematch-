"""Follow-up experiments: why does the hybrid trail popularity and user-kNN, and what helps?

    python -m evaluation.ablation_study --data ../data/raw/ml-latest-small-download/ml-latest-small --out ../docs/academic-report/results

Protocol (identical to evaluation.evaluate; that module, the split and its committed results are NOT modified):
  * every choice is made on the VALIDATION window (history = train, target = val);
  * the TEST window (history = train + val) is only used to REPORT; no choice looks at it;
  * one-factor-at-a-time sweeps around the committed hybrid configuration, then the per-factor validation winners
    are combined into one "tuned-v2" configuration and evaluated once on test;
  * all results are written, including regressions. Nothing is rounded up or filtered.
The CF-augmented hybrid is an OFFLINE research variant (it needs collaborative data the product does not collect yet).
"""
from __future__ import annotations

import argparse
import json
import time
from dataclasses import replace
from pathlib import Path

import numpy as np
import pandas as pd
import scipy.sparse as sp
from sklearn.preprocessing import normalize

from evaluation.evaluate import build_catalogue, evaluate_ranker, positives_by_user
from evaluation.rankers import (Catalogue, HybridConfig, HybridRanker, PopularityRanker, Priors, UserKNNRanker, _exclude,
                                _top, compute_priors, mmr_rerank)
from evaluation.split import temporal_split
from features.movielens import build_documents, load_movielens
from features.similarity import fit_count, fit_tfidf, svd_vectors


class ExtHybrid(HybridRanker):
    """Hybrid plus two research knobs: candidate floor (min train positives) and item-CF blend."""

    def __init__(self, cat, priors, cfg, name, min_pos: int = 0, cf: sp.csr_matrix | None = None, w_cf: float = 0.0):
        super().__init__(cat, priors, cfg, name)
        self.min_pos, self.cf, self.w_cf = min_pos, cf, w_cf

    def rank(self, hist, seen, k):
        ref_year = float(pd.to_datetime(hist["timestamp"].max(), unit="s").year) if len(hist) else None
        s = self.score(hist, ref_year)
        if self.cf is not None and self.w_cf > 0 and len(hist):
            liked = hist[hist["rating"] >= 4.0]
            if len(liked):
                h = np.zeros(self.cat.n, dtype=np.float32)
                h[liked["movie_id"].map(self.cat.row_of).to_numpy()] = 1.0
                c = np.asarray(self.cf.T @ (self.cf @ h)).ravel()
                s = s + self.w_cf * (c / c.max() if c.max() > 0 else c)
        s = _exclude(s, seen)
        if self.min_pos > 0:
            s[self.p.pos_count < self.min_pos] = -np.inf
        if self.cfg.mmr_lambda is None:
            return _top(s, k)
        return mmr_rerank(s, self.cat.x_tfidf, self.cfg.mmr_lambda, k, self.cfg.mmr_pool)


def item_cf_matrix(train: pd.DataFrame, cat: Catalogue) -> sp.csr_matrix:
    """User x item binary positives (TRAIN only), item columns L2-normalised, so cf.T @ cf is item cosine."""
    pos = train[train["rating"] >= 4.0]
    users = {int(u): i for i, u in enumerate(np.sort(train["user_id"].unique()))}
    r = sp.csr_matrix((np.ones(len(pos), dtype=np.float32), (pos["user_id"].map(users).to_numpy(), pos["movie_id"].map(cat.row_of).to_numpy())),
                      shape=(len(users), cat.n))
    return normalize(r, norm="l2", axis=0).tocsr()


def with_matrix(cat: Catalogue, x: sp.csr_matrix) -> Catalogue:
    return replace(cat, x_tfidf=x.tocsr())


def run(data_dir: Path, out_dir: Path, base_results: Path) -> dict:
    t0 = time.perf_counter()
    data = load_movielens(data_dir)
    cat = build_catalogue(data)
    sp_ = temporal_split(data.ratings)
    users = sp_.users
    priors = compute_priors(sp_.train, cat)
    by_user = lambda df: {int(u): g for u, g in df.groupby("user_id")}
    empty = sp_.train.iloc[0:0]
    train_u = {u: by_user(sp_.train).get(u, empty) for u in users}
    trainval_u = {u: by_user(pd.concat([sp_.train, sp_.val])).get(u, empty) for u in users}
    val_t, test_t = positives_by_user(sp_.val), positives_by_user(sp_.test)
    base = HybridConfig(**{k: v for k, v in json.loads(base_results.read_text())["selected_hybrid_config"].items()})

    def ev(rk, window):
        h, t = (train_u, val_t) if window == "val" else (trainval_u, test_t)
        r = evaluate_ranker(rk, users, h, t, cat, priors)
        return {"ndcg@10": r["NDCG@10"]["mean"], "p@10": r["P@10"]["mean"], "recall@10": r["R@10"]["mean"], "coverage@10": r["coverage@10"],
                "ild@10": r["diversity_ild@10"], "ci95": r["NDCG@10"]["ci95"]}

    families: dict[str, list[dict]] = {}

    def sweep(family: str, variants: list[tuple[str, object]], build):
        """variants: (label, value); build(value) -> Ranker. Records validation AND test for every variant."""
        rows = []
        for label, value in variants:
            rk = build(value)
            rows.append({"variant": label, "value": value if isinstance(value, (int, float, str, type(None))) else label, "val": ev(rk, "val"), "test": ev(rk, "test")})
        best = max(rows, key=lambda r: r["val"]["ndcg@10"])  # selection on VALIDATION only
        for r in rows:
            r["selected_on_validation"] = r is best
        families[family] = rows
        print(f"[{time.perf_counter() - t0:6.0f}s] {family}: selected {best['variant']} (val {best['val']['ndcg@10']:.4f}, test {best['test']['ndcg@10']:.4f})", flush=True)
        return best

    # 1. feature representation -------------------------------------------------
    docs_variants = {
        "tfidf (current: genre x3, tags x2, title)": dict(),
        "tfidf genre x1": dict(genre_weight=1),
        "tfidf genre x5": dict(genre_weight=5),
        "tfidf no tags": dict(use_tags=False),
        "tfidf genres only": dict(use_tags=False, use_title=False),
    }
    rep_x: dict[str, sp.csr_matrix] = {}
    for label, kw in docs_variants.items():
        rep_x[label] = fit_tfidf(build_documents(data, **kw))[1]
    docs0 = build_documents(data)
    rep_x["count (binary, L2)"] = fit_count(docs0)[1]
    for d in (64, 128, 256):
        z = svd_vectors(rep_x["tfidf (current: genre x3, tags x2, title)"], d)[1]
        rep_x[f"tfidf + SVD {d}"] = sp.csr_matrix(z)
    best_rep = sweep("feature_representation", [(k, k) for k in rep_x], lambda k: HybridRanker(with_matrix(cat, rep_x[k]), priors, base, k))
    x_best = rep_x[best_rep["value"]]
    cat_b = with_matrix(cat, x_best)

    # 2. negative-feedback weight, 3. decay, 4. popularity blend (on the chosen representation) ------
    best_neg = sweep("negative_feedback_weight", [(f"w_neg={v}", v) for v in (0.0, 0.1, 0.25, 0.5, 1.0)], lambda v: HybridRanker(cat_b, priors, replace(base, w_neg=v)))
    decay_grid = [(f"order_decay={o}, tau={t}", (o, t)) for o in (1.0, 0.97, 0.9, 0.8) for t in (None, 24.0, 72.0, 168.0)]
    best_dec = sweep("interest_decay", decay_grid, lambda v: HybridRanker(cat_b, priors, replace(base, order_decay=v[0], tau_hours=v[1])))
    best_pop = sweep("popularity_blend", [(f"w_pop={v}", v) for v in (0.05, 0.1, 0.2, 0.3, 0.5, 0.8, 1.2)], lambda v: HybridRanker(cat_b, priors, replace(base, w_pop=v)))

    tuned = replace(base, w_neg=best_neg["value"], order_decay=best_dec["value"][0] if isinstance(best_dec["value"], tuple) else base.order_decay,
                    tau_hours=base.tau_hours, w_pop=best_pop["value"])
    # decay value is a tuple, recover it from the label-keyed rows
    for r in families["interest_decay"]:
        if r["selected_on_validation"]:
            o, t = next(v for lab, v in decay_grid if lab == r["variant"])
            tuned = replace(tuned, order_decay=o, tau_hours=t)

    # 5. candidate floor, 6. CF blend ------------------------------------------------------
    best_floor = sweep("candidate_floor_min_train_positives", [(f"min_pos={v}", v) for v in (0, 1, 2, 3, 5, 10)], lambda v: ExtHybrid(cat_b, priors, tuned, "floor", min_pos=v))
    cf = item_cf_matrix(sp_.train, cat)
    best_cf = sweep("item_cf_blend_OFFLINE_ONLY", [(f"w_cf={v}", v) for v in (0.0, 0.25, 0.5, 1.0, 2.0, 4.0)], lambda v: ExtHybrid(cat_b, priors, tuned, "cf", min_pos=best_floor["value"], cf=cf, w_cf=v))
    # 7. MMR trade-off on the full tuned system
    sweep("mmr_lambda", [("no MMR", None)] + [(f"lambda={v}", v) for v in (0.5, 0.7, 0.85)],
          lambda v: ExtHybrid(cat_b, priors, replace(tuned, mmr_lambda=v), "mmr", min_pos=best_floor["value"], cf=cf, w_cf=best_cf["value"]))

    # final systems on the test window ------------------------------------------------
    finals = {
        "committed hybrid (evaluation-results.json)": HybridRanker(cat, priors, base),
        "tuned-v2 content-only (validation-selected, no CF)": ExtHybrid(cat_b, priors, tuned, "v2", min_pos=best_floor["value"]),
        "tuned-v2 + item-CF blend (offline research variant)": ExtHybrid(cat_b, priors, tuned, "v2cf", min_pos=best_floor["value"], cf=cf, w_cf=best_cf["value"]),
        "most popular (train)": PopularityRanker(priors),
        "user-kNN CF (comparator)": UserKNNRanker(sp_.train, cat),
    }
    final_rows = {n: {"val": ev(rk, "val"), "test": ev(rk, "test")} for n, rk in finals.items()}
    print(f"[{time.perf_counter() - t0:6.0f}s] finals done", flush=True)

    # cold vs warm segmentation on TEST (segments by the number of positives in train+val history) -----
    npos = {u: int((trainval_u[u]["rating"] >= 4.0).sum()) for u in users}
    cuts = np.quantile(list(npos.values()), [1 / 3, 2 / 3])
    segs = {"low (<= %d positives)" % cuts[0]: [u for u in users if npos[u] <= cuts[0]],
            "mid": [u for u in users if cuts[0] < npos[u] <= cuts[1]],
            "high (> %d positives)" % cuts[1]: [u for u in users if npos[u] > cuts[1]]}
    seg_out = {}
    for sname, su in segs.items():
        seg_out[sname] = {"n_users": len(su)}
        for n, rk in finals.items():
            r = evaluate_ranker(rk, su, trainval_u, test_t, cat, priors)
            seg_out[sname][n] = r["NDCG@10"]["mean"]

    summary = {
        "protocol": "choices on validation window only; test window used for reporting; evaluation.evaluate untouched",
        "base_config": base.__dict__,
        "tuned_v2_config": tuned.__dict__,
        "selected": {"representation": best_rep["variant"], "candidate_floor": best_floor["variant"], "cf_blend": best_cf["variant"]},
        "families": families,
        "finals": final_rows,
        "segments_test_ndcg10": seg_out,
        "caveats": [
            "Tags come from all users and all times (MovieLens tag file), a mild content-side leakage shared by every variant and by the committed results.",
            "Item-CF blend uses train-window positives only but is not part of the shipped product.",
            "One-factor-at-a-time sweeps do not explore interactions; many comparisons on one test window can still favour luck, so differences below the CI width should not be read as real.",
        ],
        "runtime_seconds": round(time.perf_counter() - t0, 1),
    }
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "ablation-study.json").write_text(json.dumps(summary, indent=2, default=float), encoding="utf-8")
    return summary


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--data", required=True, type=Path)
    p.add_argument("--out", required=True, type=Path)
    a = p.parse_args()
    run(a.data, a.out, a.out / "evaluation-results.json")


if __name__ == "__main__":
    main()
