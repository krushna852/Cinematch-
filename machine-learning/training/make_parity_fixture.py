"""Generate tests/fixtures/ranking-parity.json: tiny catalogue + Python-reference rankings for TS parity tests."""
import json
from pathlib import Path

import numpy as np
import pandas as pd

from evaluation.rankers import Catalogue, HybridConfig, HybridRanker, Priors, interest_vectors
from features.similarity import fit_tfidf

DOCS = ["genre_scifi genre_scifi t_matrix", "genre_scifi t_matrix t_reloaded", "genre_romance genre_comedy t_love",
        "genre_romance t_love t_story", "genre_thriller genre_crime t_heist", "genre_thriller t_heist t_night",
        "genre_scifi genre_thriller t_matrix t_night", "genre_comedy t_story t_heist"]
YEARS = [1999, 2003, 1995, 2005, 2001, 2010, 2008, 1998]


def main(out: Path):
    _, x = fit_tfidf(DOCS, min_df=1, max_df=1.0)
    cat = Catalogue(np.arange(1, len(DOCS) + 1), np.array(YEARS, float), x, x)
    pop = np.array([0.9, 0.5, 0.7, 0.2, 0.4, 0.1, 0.6, 0.3])
    pri = Priors(np.zeros(len(DOCS)), np.zeros(len(DOCS)), pop, np.full(len(DOCS), 1 / len(DOCS)))
    cases = []
    for name, events, cfg in [
        ("likes-scifi", [(1, 5.0, 100), (2, 4.5, 200)], HybridConfig()),
        ("dislike-thriller", [(1, 5.0, 100), (5, 0.5, 200), (3, 4.0, 300)], HybridConfig(order_decay=0.9)),
        ("tau-decay", [(3, 5.0, 0), (1, 5.0, 3600 * 80)], HybridConfig(tau_hours=72.0, w_neg=0.0)),
        ("cold-one-event", [(7, 4.0, 10)], HybridConfig()),
        ("no-events", [], HybridConfig()),
    ]:
        hist = pd.DataFrame(events, columns=["movie_id", "rating", "timestamp"]).assign(user_id=1)
        seen = np.array([cat.row_of[m] for m in hist["movie_id"]], dtype=int)
        rk = HybridRanker(cat, pri, cfg)
        ref_year = float(pd.to_datetime(hist["timestamp"].max(), unit="s").year) if len(hist) else None
        scores = rk.score(hist, ref_year)
        ranked = rk.rank(hist, seen, 5)
        cases.append({"name": name, "events": [{"movieId": m, "rating": r, "ts": t} for m, r, t in events],
                      "config": {"wPos": cfg.w_pos, "wNeg": cfg.w_neg, "wPop": cfg.w_pop, "wRec": cfg.w_rec,
                                 "orderDecay": cfg.order_decay, "tauHours": cfg.tau_hours},
                      "scores": [float(s) for s in scores], "topIds": [int(cat.movie_ids[i]) for i in ranked]})
    fx = {"ids": [int(i) for i in cat.movie_ids], "years": YEARS, "popHat": pop.tolist(),
          "csr": {"nCols": int(x.shape[1]), "indptr": x.indptr.tolist(), "indices": x.indices.tolist(),
                  "data": [float(v) for v in x.data]}, "cases": cases}
    out.write_text(json.dumps(fx, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main(Path("../tests/fixtures/ranking-parity.json"))
