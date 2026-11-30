#!/usr/bin/env node
/** Manually refreshes the immediately rendered recent-release snapshot from CC0 Wikidata.
 * Usage: node scripts/refresh-latest-wikidata.mjs        (needs Node 24: runs the shared .ts logic)
 * No API key, no TMDB, no artwork scraping, no writes to cloud services, no daemon.
 * A failed or empty refresh leaves the last verified snapshot intact.
 * Verification logic is shared with the app (apps/web-app/src/lib/latest/types.ts) so the
 * script and the live feed cannot drift apart.
 */
import fs from "node:fs";
import path from "node:path";
import { applyReleaseVerification } from "../apps/web-app/src/lib/latest/types.ts";

const root = path.resolve(import.meta.dirname, "..");
const output = path.join(root, "apps/web-app/src/lib/latest/initial.json");
const UA = "CineMatchAI/0.1 (educational read-only Wikimedia metadata client)";
const now = new Date();
const start = new Date(now.getTime() - 120 * 86400000).toISOString().slice(0, 10);
const end = now.toISOString().slice(0, 10);
const query = `PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
SELECT ?film ?label ?date ?links WHERE {
 ?film wdt:P31 wd:Q11424; wdt:P577 ?date; rdfs:label ?label; wikibase:sitelinks ?links.
 FILTER(LANG(?label)="en")
 FILTER(?links >= 4)
 FILTER(?date >= "${start}T00:00:00Z"^^xsd:dateTime && ?date <= "${end}T23:59:59Z"^^xsd:dateTime)
}
ORDER BY DESC(?date) DESC(?links) LIMIT 50`;

async function getJson(url, ms) {
  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(ms) });
      if (response.status === 429 || response.status >= 500) throw new Error("HTTP " + response.status);
      if (!response.ok) throw new Error("HTTP " + response.status + " (not retried)");
      return await response.json();
    } catch (e) {
      lastError = e;
      if (String(e?.message).includes("not retried")) break;
      await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt)); // polite exponential backoff
    }
  }
  throw lastError;
}

try {
  const doc = await getJson("https://query.wikidata.org/sparql?format=json&query=" + encodeURIComponent(query), 45000);
  const seen = new Set();
  const items = [];
  for (const r of doc.results?.bindings ?? []) {
    const id = /^https?:\/\/www\.wikidata\.org\/entity\/(Q[1-9][0-9]*)$/.exec(r.film?.value ?? "")?.[1];
    const title = r.label?.value?.trim();
    const d = new Date(r.date?.value);
    if (!id || !title || title.length > 150 || !Number.isFinite(d.getTime()) || d.getTime() > now.getTime() + 86400000 || seen.has(id)) continue;
    seen.add(id);
    items.push({ id, title, releaseDate: d.toISOString().slice(0, 10), sourceUrl: "https://www.wikidata.org/wiki/" + id });
  }
  if (items.length < 4) throw new Error("Wikidata yielded too few recent-film dates");
  const candidates = items.slice(0, 40);
  const claimsDoc = await getJson("https://www.wikidata.org/w/api.php?" + new URLSearchParams({
    action: "wbgetentities", ids: candidates.map((f) => f.id).join("|"),
    props: "claims", format: "json", formatversion: "2",
  }), 20000);
  const verified = applyReleaseVerification(candidates, claimsDoc.entities ?? {}, now).slice(0, 18);
  if (verified.length < 4) throw new Error("Too few titles with verified recent original release dates");
  fs.writeFileSync(output, JSON.stringify({ updatedAt: now.toISOString(), items: verified }, null, 2) + "\n");
  console.log("VERIFIED_WIKIDATA_SNAPSHOT_ITEMS=" + verified.length);
  console.log("MONTH_PRECISION_ITEMS=" + verified.filter((f) => f.datePrecision === "month").length);
  console.log("UPDATED_AT=" + now.toISOString());
  console.log("Next: node scripts/latest-data-quality.mjs --online");
} catch (e) {
  console.error("Snapshot refresh failed, keeping any existing snapshot:", e instanceof Error ? e.message : "unknown error");
  process.exitCode = 1;
}
