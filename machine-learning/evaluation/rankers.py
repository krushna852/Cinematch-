"""Offline reference implementations of the rankers compared in the experiment.

The production ranker is TypeScript (see apps/web-app/src/lib/ranking). This Python version is the
evaluation reference and must stay numerically aligned with it (shared fixtures in tests).
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field

import numpy as np
import pandas as pd
import scipy.sparse as sp
from sklearn.preprocessing import normalize

LN2 = math.log(2)


@dataclass
class Catalogue:
    movie_ids: np.ndarray            # row -> movie_id
    years: np.ndarray                # row -> release year (float, nan if missing)
    x_tfidf: sp.csr_matrix
    x_count: sp.csr_matrix
    row_of: dict[int, int] = field(default_factory=dict)

    def __post_init__(self):
        self.row_of = {int(m): i for i, m in enumerate(self.movie_ids)}

    @property
    def n(self) -> int:
        return len(self.movie_ids)


@dataclass
class Priors:
    """Popularity statistics computed from the TRAIN window only (leakage control)."""
    pos_count: np.ndarray
    wr: np.ndarray
    pop_hat: np.ndarray      # in [0,1]
    pop_share: np.ndarray    # for novelty


def compute_priors(train: pd.DataFrame, cat: Catalogue) -> Priors:
    rows = train["movie_id"].map(cat.row_of).to_numpy()
    n = cat.n
    cnt = np.bincount(rows, minlength=n).astype(float)
    pos_cnt = np.bincount(rows[train["rating"].to_numpy() >= 4.0], minlength=n).astype(float)
    sums = np.bincount(rows, weights=train["rating"].to_numpy(), minlength=n)
    c_mean = train["rating"].mean()
    m = max(np.quantile(cnt[cnt > 0], 0.8), 1.0)
    mean_r = np.divide(sums, cnt, out=np.zeros(n), where=cnt > 0)
    wr = (cnt / (cnt + m)) * mean_r + (m / (cnt + m)) * c_mean
    raw = wr * np.log1p(cnt)
    span = raw.max() - raw.min()
    pop_hat = (raw - raw.min()) / span if span > 0 else np.zeros(n)
    share = (cnt + 1.0) / (cnt.sum() + n)
    return Priors(pos_cnt, wr, pop_hat, share)


@dataclass(frozen=True)
class HybridConfig:
    w_pos: float = 0.55
    w_neg: float = 0.25
    w_pop: float = 0.10
    w_rec: float = 0.05
    order_decay: float = 1.0     # per newer event; 1.0 = off
    tau_hours: float | None = None
    mmr_lambda: float | None = None  # None = no diversity re-rank
    mmr_pool: int = 100
    cold_blend_n: int = 3        # alpha = min(1, n_pos / cold_blend_n)

    def label(self) -> str:
        return (f"pos{self.w_pos}-neg{self.w_neg}-pop{self.w_pop}-rec{self.w_rec}-od{self.order_decay}"
                f"-tau{self.tau_hours}-mmr{self.mmr_lambda}")


def event_weights(ratings: np.ndarray) -> np.ndarray:
    """Spec 4.4: rating r -> 3*(r-2.75)/2.25 (0.5 => -3, 5 => +3)."""
    return 3.0 * (ratings - 2.75) / 2.25


def interest_vectors(items: np.ndarray, ratings: np.ndarray, ts: np.ndarray, x: sp.csr_matrix,
                     order_decay: float = 1.0, tau_hours: float | None = None):
    """Return (u_plus, u_minus) L2-normalised dense vectors (or None) from chronologically ordered events."""
    if len(items) == 0:
        return None, None
    order = np.argsort(ts, kind="mergesort")
    items, ratings, ts = items[order], ratings[order], ts[order]
    w = event_weights(ratings)
    if tau_hours:
        dt_h = (ts.max() - ts) / 3600.0
        w = w * np.exp(-LN2 * dt_h / tau_hours)
    if order_decay < 1.0:
        rank_from_newest = np.arange(len(items))[::-1]
        w = w * (order_decay ** rank_from_newest)
    out = []
    for mask, sign in ((w > 0, 1.0), (w < 0, -1.0)):
        if mask.any():
            u = np.asarray(x[items[mask]].T @ (sign * w[mask])).ravel()
            nrm = np.linalg.norm(u)
            out.append(u / nrm if nrm > 0 else None)
        else:
            out.append(None)
    return out[0], out[1]


def _exclude(scores: np.ndarray, seen: np.ndarray) -> np.ndarray:
    s = scores.astype(float).copy()
    s[seen] = -np.inf
    return s


def _top(scores: np.ndarray, k: int) -> list[int]:
    k = min(k, len(scores))
    part = np.argpartition(-scores, k - 1)[:k]
    return [int(i) for i in part[np.lexsort((part, -scores[part]))]]


def mmr_rerank(scores: np.ndarray, x: sp.csr_matrix, lam: float, k: int, pool: int = 100) -> list[int]:
    cand = _top(scores, pool)
    cand = [c for c in cand if np.isfinite(scores[c])]
    if not cand:
        return []
    s = scores[cand]
    rng = s.max() - s.min()
    s = (s - s.min()) / rng if rng > 0 else np.ones_like(s)
    sim = (x[cand] @ x[cand].T).toarray()
    chosen: list[int] = []
    remaining = list(range(len(cand)))
    while remaining and len(chosen) < k:
        best, best_val = None, -np.inf
        for j in remaining:
            red = max((sim[j, c] for c in chosen), default=0.0)
            val = lam * s[j] - (1 - lam) * red
            if val > best_val + 1e-12:
                best, best_val = j, val
        chosen.append(best)
        remaining.remove(best)
    return [cand[j] for j in chosen]


class Ranker:
    name = "base"

    def rank(self, hist: pd.DataFrame, seen: np.ndarray, k: int) -> list[int]:
        raise NotImplementedError


class RandomRanker(Ranker):
    name = "Random"

    def __init__(self, cat: Catalogue, seed: int = 42):
        self.cat, self.seed = cat, seed

    def rank(self, hist, seen, k):
        rng = np.random.default_rng(self.seed + int(hist["user_id"].iloc[0]) if len(hist) else self.seed)
        s = rng.random(self.cat.n)
        return _top(_exclude(s, seen), k)


class PopularityRanker(Ranker):
    name = "Most popular (train)"

    def __init__(self, priors: Priors):
        self.p = priors

    def rank(self, hist, seen, k):
        return _top(_exclude(self.p.pos_count + 1e-6 * self.p.pop_hat, seen), k)


class BayesianRanker(Ranker):
    name = "Bayesian top-rated (train)"

    def __init__(self, priors: Priors):
        self.p = priors

    def rank(self, hist, seen, k):
        return _top(_exclude(self.p.wr * np.log1p(self.p.pos_count), seen), k)


class ContentMeanRanker(Ranker):
    """Classic content baseline: cosine to the mean vector of the user's liked items (unweighted)."""

    def __init__(self, x: sp.csr_matrix, cat: Catalogue, name: str):
        self.x, self.cat, self.name = x, cat, name

    def rank(self, hist, seen, k):
        liked = hist[hist["rating"] >= 4.0]
        if liked.empty:
            return []
        rows = liked["movie_id"].map(self.cat.row_of).to_numpy()
        u = np.asarray(self.x[rows].mean(axis=0)).ravel()
        nrm = np.linalg.norm(u)
        s = self.x @ (u / nrm) if nrm > 0 else np.zeros(self.cat.n)
        return _top(_exclude(np.asarray(s).ravel(), seen), k)


class UserKNNRanker(Ranker):
    """Collaborative-filtering comparator (offline only), trained on TRAIN interactions."""
    name = "User-kNN CF (comparator)"

    def __init__(self, train: pd.DataFrame, cat: Catalogue, n_neighbours: int = 50):
        pos = train[train["rating"] >= 4.0]
        users = np.sort(train["user_id"].unique())
        self.urow = {int(u): i for i, u in enumerate(users)}
        r = sp.csr_matrix((np.ones(len(pos), dtype=np.float32),
                           (pos["user_id"].map(self.urow).to_numpy(), pos["movie_id"].map(cat.row_of).to_numpy())),
                          shape=(len(users), cat.n))
        self.r = normalize(r, norm="l2").tocsr()
        self.cat, self.k = cat, n_neighbours

    def rank(self, hist, seen, k):
        liked = hist[hist["rating"] >= 4.0]
        if liked.empty:
            return []
        h = np.zeros(self.cat.n, dtype=np.float32)
        h[liked["movie_id"].map(self.cat.row_of).to_numpy()] = 1.0
        h /= max(np.linalg.norm(h), 1e-9)
        sims = np.asarray(self.r @ h).ravel()
        uid = int(hist["user_id"].iloc[0])
        if uid in self.urow:
            sims[self.urow[uid]] = 0.0  # never use the user's own train row
        top = np.argpartition(-sims, self.k)[: self.k]
        s = np.asarray(self.r[top].T @ sims[top]).ravel()
        return _top(_exclude(s, seen), k)


class HybridRanker(Ranker):
    """Interest vector (u+/u-) + popularity + recency, optional MMR diversity re-rank."""

    def __init__(self, cat: Catalogue, priors: Priors, cfg: HybridConfig, name: str | None = None):
        self.cat, self.p, self.cfg = cat, priors, cfg
        self.name = name or "Hybrid"

    def score(self, hist: pd.DataFrame, ref_year: float | None = None):
        c = self.cfg
        rows = hist["movie_id"].map(self.cat.row_of).to_numpy()
        up, un = interest_vectors(rows, hist["rating"].to_numpy(), hist["timestamp"].to_numpy(dtype=float),
                                  self.cat.x_tfidf, c.order_decay, c.tau_hours)
        n_pos = int((hist["rating"] >= 4.0).sum())
        cos_pos = np.asarray(self.cat.x_tfidf @ up).ravel() if up is not None else np.zeros(self.cat.n)
        cos_neg = np.maximum(0.0, np.asarray(self.cat.x_tfidf @ un).ravel()) if un is not None else np.zeros(self.cat.n)
        if ref_year is None:
            ref_year = float(np.nanmax(self.cat.years))
        age = np.clip(ref_year - np.nan_to_num(self.cat.years, nan=ref_year - 30), 0, None)
        rec = np.exp(-age / 5.0)  # MovieLens has release year only, so recency uses a 5-year scale (not 180 days)
        alpha = min(1.0, n_pos / c.cold_blend_n) if c.cold_blend_n else 1.0
        personal = c.w_pos * cos_pos - c.w_neg * cos_neg
        s = alpha * personal + c.w_pop * self.p.pop_hat + c.w_rec * rec
        # Cold users: popularity takes over (blend toward cold-start score)
        s = s + (1 - alpha) * (c.w_pop + c.w_pos) * self.p.pop_hat
        return s

    def rank(self, hist, seen, k):
        ref_year = None
        if len(hist):
            ref_year = float(pd.to_datetime(hist["timestamp"].max(), unit="s").year)
        s = _exclude(self.score(hist, ref_year), seen)
        if self.cfg.mmr_lambda is None:
            return _top(s, k)
        return mmr_rerank(s, self.cat.x_tfidf, self.cfg.mmr_lambda, k, self.cfg.mmr_pool)
