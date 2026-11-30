"""Ranking metrics. All functions take a ranked list of item indices and a set of relevant indices."""
from __future__ import annotations

import math
from collections.abc import Sequence

import numpy as np


def precision_at_k(ranked: Sequence[int], relevant: set[int], k: int) -> float:
    if k <= 0:
        return 0.0
    return sum(1 for i in ranked[:k] if i in relevant) / k


def recall_at_k(ranked: Sequence[int], relevant: set[int], k: int) -> float:
    if not relevant:
        return 0.0
    return sum(1 for i in ranked[:k] if i in relevant) / len(relevant)


def hit_rate_at_k(ranked: Sequence[int], relevant: set[int], k: int) -> float:
    return 1.0 if any(i in relevant for i in ranked[:k]) else 0.0


def ndcg_at_k(ranked: Sequence[int], relevant: set[int], k: int) -> float:
    dcg = sum(1.0 / math.log2(r + 2) for r, i in enumerate(ranked[:k]) if i in relevant)
    ideal = sum(1.0 / math.log2(r + 2) for r in range(min(k, len(relevant))))
    return dcg / ideal if ideal > 0 else 0.0


def catalogue_coverage(lists: Sequence[Sequence[int]], n_items: int, k: int) -> float:
    seen = {i for lst in lists for i in lst[:k]}
    return len(seen) / n_items


def intra_list_diversity(ranked: Sequence[int], x, k: int) -> float:
    """1 - mean pairwise cosine over the top-k. `x` must be L2-normalised rows (sparse or dense)."""
    top = list(ranked[:k])
    if len(top) < 2:
        return 0.0
    sims = x[top] @ x[top].T
    sims = sims.toarray() if hasattr(sims, "toarray") else np.asarray(sims)
    n = len(top)
    mean_pair = (sims.sum() - np.trace(sims)) / (n * (n - 1))
    return float(1.0 - mean_pair)


def novelty(ranked: Sequence[int], pop_share: np.ndarray, k: int) -> float:
    """Mean self-information -log2(popularity share) of the top-k (higher = less popular)."""
    top = list(ranked[:k])
    if not top:
        return 0.0
    return float(np.mean([-math.log2(max(pop_share[i], 1e-12)) for i in top]))


def bootstrap_ci(values: np.ndarray, n_boot: int = 1000, seed: int = 42, alpha: float = 0.05) -> tuple[float, float]:
    rng = np.random.default_rng(seed)
    values = np.asarray(values, dtype=float)
    if len(values) == 0:
        return (float("nan"), float("nan"))
    means = values[rng.integers(0, len(values), size=(n_boot, len(values)))].mean(axis=1)
    return float(np.quantile(means, alpha / 2)), float(np.quantile(means, 1 - alpha / 2))
