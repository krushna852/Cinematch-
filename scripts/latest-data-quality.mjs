#!/usr/bin/env node
/** Data-quality report for the recent-film snapshot (apps/web-app/src/lib/latest/initial.json).
 * Offline by default. Add --online to re-verify every item against Wikidata (read-only, one
 * wbgetentities request). Exit code 1 when any check fails. Writes nothing.
 */
import fs from "node:fs";
import path from "node:path";
import { applyReleaseVerification, formatReleaseDate } from "../apps/web-app/src/lib/latest/types.ts";

const file = path.resolve(import.meta.dirname, "../apps/web-app/src/lib/latest/initial.json");
const snapshot = JSON.parse(fs.readFileSync(file, "utf8"));
const now = new Date();
const online = process.argv.includes("--online");
const items = snapshot.items ?? [];
const problems = [];
const ageHours = (now.getTime() - Date.parse(snapshot.updatedAt)) / 3600000;

if (!Number.isFinite(ageHours)) problems.push("updatedAt is not a valid timestamp");
else if (ageHours > 48) problems.push(`snapshot is ${ageHours.toFixed(1)} h old (> 48 h): the app ignores it until refreshed`);
if (items.length < 2) problems.push("fewer than 2 items: the app falls back to the MovieLens classics hero");

const ids = new Set();
let duplicates = 0, nulls = 0, badIds = 0, badLinks = 0, badDates = 0, future = 0;
for (const f of items) {
  if (ids.has(f.id)) duplicates++;
  ids.add(f.id);
  if (!f.id || !f.title || !f.releaseDate || !f.sourceUrl) nulls++;
  if (!/^Q[1-9][0-9]*$/.test(f.id ?? "")) badIds++;
  if (f.sourceUrl !== "https://www.wikidata.org/wiki/" + f.id) badLinks++;
  const t = Date.parse(f.releaseDate + "T00:00:00Z");
  if (!Number.isFinite(t)) badDates++;
  else if (t > now.getTime() + 86400000) future++;
}
for (const [label, n] of [["duplicate ids", duplicates], ["null/empty fields", nulls], ["non-Q ids", badIds], ["source links not matching the Q id", badLinks], ["unparseable dates", badDates], ["future-dated items", future]]) {
  if (n) problems.push(`${n} ${label}`);
}

let online_result = "not run (pass --online)";
if (online) {
  try {
    const response = await fetch("https://www.wikidata.org/w/api.php?" + new URLSearchParams({
      action: "wbgetentities", ids: items.map((f) => f.id).join("|"), props: "claims", format: "json", formatversion: "2",
    }), { headers: { "User-Agent": "CineMatchAI/0.1 (educational read-only Wikimedia metadata client)", Accept: "application/json" }, signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const entities = (await response.json()).entities ?? {};
    const kept = applyReleaseVerification(items, entities, now);
    const dropped = items.filter((f) => !kept.some((k) => k.id === f.id)).map((f) => f.id);
    online_result = `${kept.length}/${items.length} items still verified against Wikidata`;
    if (dropped.length) problems.push("no longer verified online: " + dropped.join(", "));
  } catch (e) {
    online_result = "FAILED to reach Wikidata: " + (e instanceof Error ? e.message : "unknown");
    problems.push("online verification could not run");
  }
}

const dates = items.map((f) => f.releaseDate).sort();
console.log(JSON.stringify({
  checkedAt: now.toISOString(),
  snapshotUpdatedAt: snapshot.updatedAt,
  ageHours: Number(ageHours.toFixed(1)),
  items: items.length,
  oldestRelease: dates[0] ?? null,
  newestRelease: dates.at(-1) ?? null,
  monthPrecisionItems: items.filter((f) => f.datePrecision === "month").length,
  sampleIds: items.slice(0, 5).map((f) => ({ id: f.id, title: f.title, shown: formatReleaseDate(f), source: f.sourceUrl })),
  online: online_result,
  problems,
}, null, 2));
process.exitCode = problems.length ? 1 : 0;
