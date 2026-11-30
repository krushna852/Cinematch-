export interface SparseCsr {
  ids: readonly number[];
  nCols: number;
  indptr: ArrayLike<number>;
  indices: ArrayLike<number>;
  data: ArrayLike<number>;
}

export interface RankEvent {
  movieId: number;
  /** Signed event weight (see eventWeight). */
  weight: number;
  /** Unix seconds. */
  ts: number;
}

export interface RankConfig {
  wPos: number;
  wNeg: number;
  wPop: number;
  wRec: number;
  orderDecay: number;
  tauHours: number | null;
  coldBlendN: number;
}

export interface ScoredItem {
  movieId: number;
  score: number;
}

export type ReasonCode = "because_liked" | "popular" | "exploring" | "new_for_you";

export interface RecommendedItem extends ScoredItem {
  reasonCode: ReasonCode;
  /** Movie id that most influenced the recommendation (for "Because you liked X"). */
  sourceMovieId: number | null;
}
