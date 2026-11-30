import { describe, expect, it } from "vitest";
import fixture from "../../../../../tests/fixtures/ranking-parity.json";
import { DEFAULT_CONFIG, SparseIndex, eventWeight, interestVectors, mmr, ratingWeight, recommend, scoreAll, topK, seededRandom } from "./ranker";

const idx = new SparseIndex({ ids: fixture.ids, ...fixture.csr });
const years = fixture.years;

describe("TypeScript ranker parity with the Python reference", () => {
  for (const c of fixture.cases) {
    it(`scores match Python for case "${c.name}"`, () => {
      const cfg = { ...DEFAULT_CONFIG, ...c.config, tauHours: c.config.tauHours ?? null, coldBlendN: 3 };
      const events = c.events.map((e) => ({ movieId: e.movieId, weight: ratingWeight(e.rating), ts: e.ts }));
      const nPositive = c.events.filter((e) => e.rating >= 4).length;
      const refYear = c.events.length ? new Date(Math.max(...c.events.map((e) => e.ts)) * 1000).getUTCFullYear() : 2010;
      const scores = scoreAll({ events, idx, popHat: fixture.popHat, years, refYear, cfg, nPositive });
      c.scores.forEach((expected, i) => expect(scores[i]).toBeCloseTo(expected, 5));
      const seen = new Set(events.map((e) => idx.rowOf.get(e.movieId)!));
      const top = topK(scores, 5, seen).map((r) => fixture.ids[r]);
      expect(top).toEqual(c.topIds);
    });
  }
});

describe("event weights", () => {
  it("follows the specification table", () => {
    expect(eventWeight("click")).toBe(1);
    expect(eventWeight("like")).toBe(3);
    expect(eventWeight("not_interested")).toBe(-3);
    expect(eventWeight("unknown")).toBe(0);
    expect(ratingWeight(0.5)).toBeCloseTo(-3);
    expect(ratingWeight(5)).toBeCloseTo(3);
  });
});

describe("interest vectors and recommend()", () => {
  it("newest event dominates under order decay", () => {
    const events = [
      { movieId: 1, weight: 3, ts: 1 },
      { movieId: 3, weight: 3, ts: 2 },
    ];
    const { pos } = interestVectors(events, idx, { orderDecay: 0.05, tauHours: null });
    const sRomance = idx.dotRowDense(idx.rowOf.get(4)!, pos!);
    const sScifi = idx.dotRowDense(idx.rowOf.get(2)!, pos!);
    expect(sRomance).toBeGreaterThan(sScifi);
  });

  it("is deterministic, excludes seen items and explains with a source", () => {
    const events = [
      { movieId: 1, weight: 3, ts: 10 },
      { movieId: 2, weight: 3, ts: 20 },
    ];
    const run = () => recommend({ events, idx, popHat: fixture.popHat, years, refYear: 2010, k: 4, cfg: DEFAULT_CONFIG, mmrLambda: 0.7 });
    const a = run();
    expect(a).toEqual(run());
    expect(a.map((i) => i.movieId)).not.toContain(1);
    expect(a.map((i) => i.movieId)).not.toContain(2);
    expect(a.some((i) => i.reasonCode === "because_liked" && i.sourceMovieId !== null)).toBe(true);
  });

  it("negative feedback suppresses similar items", () => {
    const cfg = { ...DEFAULT_CONFIG, wPop: 0 };
    const base = [{ movieId: 1, weight: 3, ts: 10 }];
    const withNeg = [...base, { movieId: 5, weight: -3, ts: 20 }];
    const a = scoreAll({ events: base, idx, popHat: fixture.popHat, years, refYear: 2010, cfg });
    const b = scoreAll({ events: withNeg, idx, popHat: fixture.popHat, years, refYear: 2010, cfg, nPositive: 3 });
    const r = idx.rowOf.get(6)!; // same genre as the disliked movie 5
    expect(b[r]).toBeLessThan(a[r]);
  });

  it("cold users get popularity ranking", () => {
    const rec = recommend({ events: [], idx, popHat: fixture.popHat, years, refYear: 2010, k: 3 });
    expect(rec.map((r) => r.movieId)).toEqual([1, 3, 7]);
    expect(rec.every((r) => r.reasonCode === "popular")).toBe(true);
  });

  it("repeat suppression and exploration slots", () => {
    const rec = recommend({
      events: [],
      idx,
      popHat: fixture.popHat,
      years,
      refYear: 2010,
      k: 5,
      suppressIds: [1],
      explorationRows: [4, 5, 6],
      explorationShare: 0.4,
      seed: 7,
    });
    expect(rec.map((r) => r.movieId)).not.toContain(1);
    expect(rec.filter((r) => r.reasonCode === "exploring")).toHaveLength(2);
    expect(rec).toHaveLength(5);
  });

  it("mmr returns distinct items", () => {
    const out = mmr(fixture.popHat, idx, new Set(), 0.5, 4);
    expect(new Set(out).size).toBe(out.length);
  });

  it("seeded random is reproducible", () => {
    const a = seededRandom(1);
    const b = seededRandom(1);
    expect([a(), a()]).toEqual([b(), b()]);
  });
});
