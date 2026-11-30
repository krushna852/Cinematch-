"""Vectorisers, chunked top-K cosine neighbours and SVD compact vectors."""
from __future__ import annotations

import numpy as np
import scipy.sparse as sp
from sklearn.decomposition import TruncatedSVD
from sklearn.feature_extraction.text import CountVectorizer, TfidfVectorizer
from sklearn.preprocessing import normalize

SEED = 42


def fit_tfidf(docs: list[str], min_df: int = 2, max_df: float = 0.6, ngram_range=(1, 1), max_features: int = 50000):
    vec = TfidfVectorizer(token_pattern=r"\S+", sublinear_tf=True, min_df=min_df, max_df=max_df,
                          ngram_range=ngram_range, max_features=max_features, norm="l2", dtype=np.float32)
    return vec, vec.fit_transform(docs).tocsr()


def fit_count(docs: list[str], min_df: int = 2, max_features: int = 20000):
    vec = CountVectorizer(token_pattern=r"\S+", binary=True, min_df=min_df, max_features=max_features, dtype=np.float32)
    x = vec.fit_transform(docs)
    return vec, normalize(x, norm="l2").tocsr()  # L2-normalised so dot product == cosine


def top_k_neighbours(x: sp.csr_matrix, k: int = 50, chunk: int = 1000):
    """Top-K cosine neighbours per row, excluding self, via chunked sparse multiply (no dense N x N)."""
    n = x.shape[0]
    k = min(k, n - 1)
    idx = np.zeros((n, k), dtype=np.int32)
    score = np.zeros((n, k), dtype=np.float32)
    xt = x.T.tocsc()
    for start in range(0, n, chunk):
        stop = min(start + chunk, n)
        block = (x[start:stop] @ xt).toarray()
        block[np.arange(stop - start), np.arange(start, stop)] = -1.0  # drop self-similarity
        # Deterministic ties: stable sort by (-score, index)
        part = np.argpartition(-block, k - 1, axis=1)[:, :k]
        for i in range(stop - start):
            cand = part[i]
            order = np.lexsort((cand, -block[i, cand]))
            idx[start + i] = cand[order]
            score[start + i] = block[i, cand[order]]
    return idx, score


def svd_vectors(x: sp.csr_matrix, n_components: int = 128, seed: int = SEED):
    n_components = max(2, min(n_components, x.shape[1] - 1, x.shape[0] - 1))
    svd = TruncatedSVD(n_components=n_components, random_state=seed)
    z = normalize(svd.fit_transform(x)).astype(np.float32)
    return svd, z, float(svd.explained_variance_ratio_.sum())
