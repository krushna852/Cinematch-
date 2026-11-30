import { describe, expect, it } from "vitest";
import type { Movie } from "@/lib/catalog/types";
import { COLLECTIONS, MOODS, curate, curatedBySlug, matches, pickSurprise, surpriseCandidates } from "./curation";

const mk = (id: number, o: Partial<Movie>): Movie => ({
  id, tmdbId: null, title: `M${id}`, year: 1999, genres: ["Drama"], avgRating: 4, ratingCount: 100,
  posterPath: null, altPosterPath: null, backdropPath: null, overview: null, source: "movielens-dev", ...o,
});

describe("curation rules", () => {
  it("slugs are unique and every definition has a sane vote floor", () => {
    const all = [...MOODS, ...COLLECTIONS];
    expect(new Set(all.map((d) => `${d.kind}/${d.slug}`)).size).toBe(all.length);
    expect(all.every((d) => d.minVotes >= 10)).toBe(true);
  });

  it("applies any/all/none genre rules, vote bounds and years", () => {
    const cozy = curatedBySlug("mood", "cozy")!;
    expect(matches(cozy, mk(1, { genres: ["Comedy"], avgRating: 3.9 }))).toBe(true);
    expect(matches(cozy, mk(2, { genres: ["Comedy", "Horror"] }))).toBe(false);
    expect(matches(cozy, mk(3, { genres: ["Comedy"], ratingCount: 5 }))).toBe(false);
    const gems = curatedBySlug("collection", "hidden-gems")!;
    expect(matches(gems, mk(4, { ratingCount: 20, avgRating: 4.2 }))).toBe(true);
    expect(matches(gems, mk(5, { ratingCount: 500, avgRating: 4.2 }))).toBe(false);
    const rc = curatedBySlug("collection", "romcoms")!;
    expect(matches(rc, mk(6, { genres: ["Romance"] }))).toBe(false);
    expect(matches(rc, mk(7, { genres: ["Romance", "Comedy"] }))).toBe(true);
    const nineties = curatedBySlug("collection", "nineties")!;
    expect(matches(nineties, mk(8, { year: 2000 }))).toBe(false);
  });

  it("orders deterministically and never fabricates entries", () => {
    const def = curatedBySlug("collection", "crime-sagas")!;
    const movies = [mk(1, { genres: ["Crime", "Drama"], avgRating: 4.1 }), mk(2, { genres: ["Crime", "Drama"], avgRating: 4.5 }), mk(3, { genres: ["Comedy"] })];
    expect(curate(def, movies, [0, 0, 0]).map((m) => m.id)).toEqual([2, 1]);
    expect(curate(def, [], [])).toEqual([]);
  });

  it("surprise skips excluded movies, handles empty pools and edge random values", () => {
    const movies = [mk(1, {}), mk(2, {}), mk(3, { avgRating: 2 }), mk(4, { ratingCount: 3 })];
    const c = surpriseCandidates(movies, new Set([2]));
    expect(c.map((m) => m.id)).toEqual([1]);
    expect(pickSurprise([], () => 0.5)).toBeNull();
    expect(pickSurprise(c, () => 0.999999)?.id).toBe(1);
    expect(pickSurprise(c, () => 1)?.id).toBe(1);
  });
});
