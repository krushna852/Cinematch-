import { describe, expect, it } from "vitest";
import { isValidTmdbPath, pickSize, posterChain, titleHue, tmdbImageUrl, tmdbSrcSet } from "./tmdb-images";

const base = { title: "T", posterPath: null, altPosterPath: null, backdropPath: null };

describe("TMDB image helpers", () => {
  it("only uses guaranteed sizes", () => {
    expect(pickSize("poster", 100)).toBe(154);
    expect(pickSize("poster", 342)).toBe(342);
    expect(pickSize("poster", 5000)).toBe(780);
    expect(pickSize("backdrop", 600)).toBe(780);
  });

  it("rejects invalid or malicious paths", () => {
    for (const bad of [null, undefined, "", "abc.jpg", "/../../etc/passwd", "/a.jpg", "/abcdefgh.exe", "//evil.com/x.jpg", "/abcdefgh.jpg?x=1", "javascript:alert(1)"]) {
      expect(isValidTmdbPath(bad as string)).toBe(false);
      expect(tmdbImageUrl(bad as string, "poster", 342)).toBeNull();
    }
    expect(isValidTmdbPath("/kqjL17yufvn9OVLyXYpvtyrFfak.jpg")).toBe(true);
  });

  it("builds URLs on the TMDB host", () => {
    expect(tmdbImageUrl("/kqjL17yufvn9OVLyXYpvtyrFfak.jpg", "poster", 300)).toBe("https://image.tmdb.org/t/p/w342/kqjL17yufvn9OVLyXYpvtyrFfak.jpg");
    expect(tmdbSrcSet("/kqjL17yufvn9OVLyXYpvtyrFfak.jpg", "poster")).toContain("w185");
    expect(tmdbSrcSet(null, "poster")).toBeUndefined();
  });
});

describe("poster fallback chain", () => {
  it("is empty when nothing valid exists (caller renders the branded SVG)", () => {
    expect(posterChain(base, 300)).toEqual([]);
    expect(posterChain({ ...base, posterPath: "bad", altPosterPath: "also bad", backdropPath: "x" }, 300)).toEqual([]);
  });

  it("orders primary, alternative, backdrop and skips an alt identical to primary", () => {
    const m = { ...base, posterPath: "/aaaaaaaaaaaa.jpg", altPosterPath: "/bbbbbbbbbbbb.jpg", backdropPath: "/cccccccccccc.jpg" };
    expect(posterChain(m, 300).map((c) => c.kind)).toEqual(["primary", "alternative", "backdrop"]);
    expect(posterChain({ ...m, altPosterPath: m.posterPath }, 300).map((c) => c.kind)).toEqual(["primary", "backdrop"]);
  });

  it("skips an invalid primary but keeps a valid alternative", () => {
    const m = { ...base, posterPath: "../../bad", altPosterPath: "/bbbbbbbbbbbb.jpg" };
    expect(posterChain(m, 300).map((c) => c.kind)).toEqual(["alternative"]);
  });
});

describe("branded poster hue", () => {
  it("is deterministic and within range", () => {
    expect(titleHue("Heat")).toBe(titleHue("Heat"));
    expect(titleHue("Heat")).not.toBe(titleHue("Alien"));
    expect(titleHue("x")).toBeGreaterThanOrEqual(0);
    expect(titleHue("x")).toBeLessThan(360);
  });
});
