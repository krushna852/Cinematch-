"""Per-user temporal split (train 70% / validation 10% / test 20% by timestamp)."""
from __future__ import annotations

from dataclasses import dataclass

import pandas as pd

POSITIVE_THRESHOLD = 4.0


@dataclass(frozen=True)
class Split:
    train: pd.DataFrame
    val: pd.DataFrame
    test: pd.DataFrame
    users: list[int]  # eligible users


def temporal_split(ratings: pd.DataFrame, min_positives: int = 10,
                   train_frac: float = 0.7, val_frac: float = 0.1) -> Split:
    r = ratings.sort_values(["user_id", "timestamp", "movie_id"], kind="mergesort").copy()
    r["pos_in_user"] = r.groupby("user_id").cumcount()
    r["n_user"] = r.groupby("user_id")["movie_id"].transform("size")
    frac = r["pos_in_user"] / r["n_user"]
    r["part"] = "test"
    r.loc[frac < train_frac + val_frac, "part"] = "val"
    r.loc[frac < train_frac, "part"] = "train"

    pos = r[r["rating"] >= POSITIVE_THRESHOLD]
    pos_counts = pos.groupby("user_id").size()
    eligible = set(pos_counts[pos_counts >= min_positives].index)

    r = r[r["user_id"].isin(eligible)]
    parts = {p: r[r["part"] == p].drop(columns=["pos_in_user", "n_user", "part"]) for p in ("train", "val", "test")}
    # Only keep users with at least one train positive and one positive in the target window used later.
    users = sorted(int(u) for u in eligible)
    return Split(parts["train"], parts["val"], parts["test"], users)
