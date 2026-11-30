/** Pure text helpers (no server-only imports so they are unit-testable and usable on the client). */

export function normaliseQuery(q: string): string {
  return q
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function slugify(title: string, year: number | null): string {
  const base = normaliseQuery(title).replace(/\s+/g, "-").slice(0, 60) || "movie";
  return year ? `${base}-${year}` : base;
}

/** Relevance of a normalised title against a normalised query. 0 = no match. */
export function titleScore(titleNorm: string, q: string): number {
  if (!q) return 0;
  if (titleNorm === q) return 100;
  if (titleNorm.startsWith(q)) return 80;
  const words = titleNorm.split(" ");
  const qWords = q.split(" ");
  if (qWords.every((w) => words.some((tw) => tw.startsWith(w)))) return 60 - Math.min(words.length, 10);
  if (titleNorm.includes(q)) return 40;
  // One-typo tolerance on whole words (edit distance <= 1) for queries of 4+ characters.
  if (qWords.every((w) => w.length >= 4 && words.some((tw) => withinOneEdit(tw, w)))) return 25;
  return 0;
}

export function withinOneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (a.length < b.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}
