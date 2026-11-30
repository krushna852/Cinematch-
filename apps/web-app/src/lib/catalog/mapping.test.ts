// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { computeMapping } from "./mapping";

describe("computeMapping (ADR-035)", () => {
  it("links unique TMDB ids and never invents identities", () => {
    const r = computeMapping([
      { id: 1, title: "A", tmdbId: 10 },
      { id: 2, title: "B", tmdbId: null },
      { id: 3, title: "C", tmdbId: 20 },
    ]);
    expect(r.entries.map((e) => e.status)).toEqual(["linked", "no_tmdb_link", "linked"]);
    expect([r.total, r.linked, r.unmapped, r.noTmdbLink, r.ambiguousTmdbLink]).toEqual([3, 2, 1, 1, 0]);
  });

  it("marks EVERY film that shares a TMDB id as ambiguous (no first-wins collision)", () => {
    const r = computeMapping([
      { id: 5, title: "X", tmdbId: 99 },
      { id: 6, title: "X again", tmdbId: 99 },
      { id: 7, title: "Y", tmdbId: 98 },
    ]);
    expect(r.entries.filter((e) => e.status === "ambiguous_tmdb_link").map((e) => e.id)).toEqual([5, 6]);
    expect(r.entries.find((e) => e.id === 5)!.claims).toBe(2);
    expect(r.linked).toBe(1);
  });

  it("treats zero, negative, fractional and non-finite ids as no link instead of coercing them", () => {
    const r = computeMapping([0, -4, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 60].map((t, i) => ({ id: i + 1, title: `t${i}`, tmdbId: t })));
    expect(r.entries.every((e) => e.status === "no_tmdb_link")).toBe(true);
  });

  it("is deterministic and independent of input order; unmapped list is sorted by id", () => {
    const rows = [
      { id: 9, title: "n", tmdbId: null },
      { id: 3, title: "d1", tmdbId: 7 },
      { id: 1, title: "d2", tmdbId: 7 },
      { id: 4, title: "ok", tmdbId: 8 },
    ];
    const a = computeMapping(rows);
    const b = computeMapping([...rows].reverse());
    expect(a.unmappedEntries.map((e) => e.id)).toEqual([1, 3, 9]);
    expect(b.unmappedEntries).toEqual(a.unmappedEntries);
    expect(b.linked).toBe(a.linked);
  });

  it("handles an empty catalogue", () => {
    expect(computeMapping([])).toMatchObject({ total: 0, linked: 0, unmapped: 0 });
  });

  // Parity with the Python importer on the real MovieLens export (skipped when the git-ignored artifacts are absent).
  const root = path.resolve(__dirname, "../../../../../data/processed");
  const moviesJson = path.join(root, "dev-catalog/movies.json");
  const unmappedCsv = path.join(root, "catalogue-import/unmapped.csv");
  it.skipIf(!fs.existsSync(moviesJson) || !fs.existsSync(unmappedCsv))("matches the Python importer's unmapped.csv exactly on the real catalogue", () => {
    const raw = JSON.parse(fs.readFileSync(moviesJson, "utf8")) as { id: number; title: string; tmdbId: number | null }[];
    const r = computeMapping(raw);
    const py = fs.readFileSync(unmappedCsv, "utf8").trim().split(/\r?\n/).slice(1).map((l) => Number(l.split(",")[0])).sort((a, b) => a - b);
    expect(r.unmappedEntries.map((e) => e.id)).toEqual(py);
    expect([r.total, r.linked, r.unmapped, r.noTmdbLink, r.ambiguousTmdbLink]).toEqual([9742, 9732, 10, 8, 2]);
  });
});
