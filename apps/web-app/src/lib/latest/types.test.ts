import { describe, expect, it } from "vitest";
import { applyReleaseVerification, classifyReleaseDate, earliestClaimYear, formatReleaseDate, parseRecentFilms, type RecentFilm, type ReleaseClaim } from "./types";

const claim = (time: string, precision: number): ReleaseClaim => ({ mainsnak: { datavalue: { value: { time, precision } } } });

describe("release-date verification", () => {
  const now = new Date("2026-11-26T14:00:00Z");
  const film = (id: string, releaseDate: string): RecentFilm => ({ id, title: id, releaseDate, sourceUrl: "https://www.wikidata.org/wiki/" + id });

  it("classifies a supported day date as day precision", () => {
    expect(classifyReleaseDate("2026-11-25", [claim("+2026-11-25T00:00:00Z", 11)])).toBe("day");
  });
  it("detects a month-only statement that SPARQL flattened to the 1st", () => {
    expect(classifyReleaseDate("2026-11-01", [claim("+2026-11-00T00:00:00Z", 10)])).toBe("month");
  });
  it("prefers day precision when both a month and a day statement exist", () => {
    expect(classifyReleaseDate("2026-11-01", [claim("+2026-11-00T00:00:00Z", 10), claim("+2026-11-01T00:00:00Z", 11)])).toBe("day");
  });
  it("returns null when no statement supports the date (including year-only precision)", () => {
    expect(classifyReleaseDate("2026-11-25", [claim("+2026-11-24T00:00:00Z", 11)])).toBeNull();
    expect(classifyReleaseDate("2026-01-01", [claim("+2026-00-00T00:00:00Z", 9)])).toBeNull();
    expect(classifyReleaseDate("2026-11-25", [])).toBeNull();
    expect(classifyReleaseDate("2026-11-25", [{ mainsnak: {} }, claim("garbage", 11)])).toBeNull();
  });
  it("finds the earliest year across statements and ignores unreadable ones", () => {
    expect(earliestClaimYear([claim("+2026-11-25T00:00:00Z", 11), claim("+1999-03-01T00:00:00Z", 11), { mainsnak: {} }])).toBe(1999);
    expect(earliestClaimYear([])).toBeNull();
  });
  it("rejects vintage re-releases, unsupported dates and unknown ids; flags month-only titles", () => {
    const entities = {
      Q1: { claims: { P577: [claim("+2026-11-25T00:00:00Z", 11)] } },
      Q2: { claims: { P577: [claim("+1977-05-25T00:00:00Z", 11), claim("+2026-11-20T00:00:00Z", 11)] } }, // restoration
      Q3: { claims: { P577: [claim("+2026-11-00T00:00:00Z", 10)] } },
      Q4: { claims: { P577: [claim("+2026-11-10T00:00:00Z", 11)] } }, // does not support 2026-11-20
    };
    const result = applyReleaseVerification(
      [film("Q1", "2026-11-25"), film("Q2", "2026-11-20"), film("Q3", "2026-11-01"), film("Q4", "2026-11-20"), film("Q5", "2026-11-20")],
      entities, now);
    expect(result.map((f) => f.id)).toEqual(["Q1", "Q3"]);
    expect(result[0].datePrecision).toBeUndefined();
    expect(result[1].datePrecision).toBe("month");
  });
  it("lets the release window roll forward into a new year (last year stays eligible, two years back does not)", () => {
    const newYear = new Date("2027-01-05T00:00:00Z");
    const entities = {
      Q1: { claims: { P577: [claim("+2026-12-20T00:00:00Z", 11)] } },
      Q2: { claims: { P577: [claim("+2025-12-20T00:00:00Z", 11)] } },
    };
    const result = applyReleaseVerification([film("Q1", "2026-12-20"), film("Q2", "2025-12-20")], entities, newYear);
    expect(result.map((f) => f.id)).toEqual(["Q1"]);
  });
  it("formats day and month precision without inventing a day", () => {
    expect(formatReleaseDate({ releaseDate: "2026-11-25" })).toBe("25 Nov 2026");
    expect(formatReleaseDate({ releaseDate: "2026-11-01", datePrecision: "month" })).toBe("Nov 2026");
    expect(formatReleaseDate({ releaseDate: "2026-11-01", datePrecision: "month" }, true)).toBe("November 2026");
  });
});

describe("Wikidata film records", () => {
  const now = new Date("2026-11-26T14:00:00Z");
  it("accepts the canonical http RDF entity and displays an https source URL", () => {
    const items = parseRecentFilms([{
      film: { value: "http://www.wikidata.org/entity/Q135713425" },
      label: { value: "Focker-in-Law" },
      date: { value: "2026-11-25T00:00:00Z" },
    }], now);
    expect(items).toEqual([{
      id: "Q135713425", title: "Focker-in-Law",
      releaseDate: "2026-11-25", sourceUrl: "https://www.wikidata.org/wiki/Q135713425",
    }]);
  });
  it("deduplicates multiple country-specific release dates without guessing other details", () => {
    const first = { film: { value: "http://www.wikidata.org/entity/Q42" }, label: { value: "Film A" }, date: { value: "2026-11-22T00:00:00Z" } };
    expect(parseRecentFilms([first, { ...first, date: { value: "2026-11-20T00:00:00Z" } }], now)).toHaveLength(1);
  });
  it("rejects malformed/future/missing records and does not trust an arbitrary image host", () => {
    const valid = { film: { value: "http://www.wikidata.org/entity/Q42" }, label: { value: "Film A" }, date: { value: "2026-11-20T00:00:00Z" } };
    const rows = [
      { ...valid, film: { value: "https://example.com/Q42" } },
      { ...valid, date: { value: "2028-01-01T00:00:00Z" } },
      { ...valid, label: { value: "" } },
      { ...valid, image: { value: "https://evil.example/poster.png" } },
    ];
    const result = parseRecentFilms(rows, now);
    expect(result).toHaveLength(1);
    expect(result[0].imageFile).toBeUndefined();
  });
  it("extracts only the Commons filename and never authorizes an image by URI alone", () => {
    const result = parseRecentFilms([{
      film: { value: "http://www.wikidata.org/entity/Q9" },
      label: { value: "Film" },
      date: { value: "2026-10-01T00:00:00Z" },
      image: { value: "http://commons.wikimedia.org/wiki/Special:FilePath/Example%20film.jpg" },
    }], now);
    expect(result[0].imageFile).toBe("Example film.jpg");
    expect(result[0].image).toBeUndefined(); // requires separately checked Commons license
  });
});
