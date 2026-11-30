import { describe, expect, it } from "vitest";
import { normaliseQuery, slugify, titleScore, withinOneEdit } from "./text";

describe("search text helpers", () => {
  it("normalises accents, case and punctuation", () => {
    expect(normaliseQuery("  Amélie!! ")).toBe("amelie");
    expect(normaliseQuery("Spider-Man: Far From Home")).toBe("spider man far from home");
  });
  it("slugifies deterministically with year", () => {
    expect(slugify("The Dark Knight", 2008)).toBe("the-dark-knight-2008");
    expect(slugify("???", null)).toBe("movie");
  });
  it("ranks exact > prefix > word-prefix > contains > typo > none", () => {
    const t = "the matrix reloaded";
    expect(titleScore(t, "the matrix reloaded")).toBe(100);
    expect(titleScore(t, "the mat")).toBe(80);
    expect(titleScore(t, "matrix")).toBeGreaterThan(titleScore(t, "trix rel"));
    expect(titleScore(t, "matrx")).toBe(25);
    expect(titleScore(t, "zzzz")).toBe(0);
  });
  it("edit distance one", () => {
    expect(withinOneEdit("matrix", "matrx")).toBe(true);
    expect(withinOneEdit("matrix", "metrox")).toBe(false);
  });
});
