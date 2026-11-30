#!/usr/bin/env node
/**
 * Pre-warm the server-side artwork cache for the most-rated catalogue films so a demo never waits on the cloud.
 * Usage: node scripts/warm-artwork.mjs [--count 200] [--origin http://localhost:3000] [--kinds poster,backdrop]
 * Requires the web app to be running with TRAKT_GATEWAY_URL/TOKEN set. Gentle by design (4 parallel, Trakt allows 1000 GET / 5 min).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, all) => (v.startsWith("--") ? [...a, [v.slice(2), all[i + 1]]] : a), []));
const count = Number(args.count ?? 200);
const origin = args.origin ?? "http://localhost:3000";
const kinds = (args.kinds ?? "poster,backdrop").split(",");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const movies = JSON.parse(fs.readFileSync(path.join(root, "data/processed/dev-catalog/movies.json"), "utf-8"));
const ids = movies.sort((a, b) => b.ratingCount - a.ratingCount).slice(0, count).map((m) => m.id);
const jobs = ids.flatMap((id) => kinds.map((k) => [id, k]));
const stats = { ok: 0, none: 0, error: 0 };
let next = 0;

async function worker() {
  while (next < jobs.length) {
    const [id, kind] = jobs[next++];
    try {
      const res = await fetch(`${origin}/api/artwork/${id}/${kind}`);
      await res.arrayBuffer();
      if (res.ok) stats.ok++;
      else if (res.status === 404) stats.none++;
      else if (res.status === 429) {
        next--; // retry later
        await new Promise((r) => setTimeout(r, 5000));
      } else stats.error++;
    } catch {
      stats.error++;
    }
    if ((stats.ok + stats.none + stats.error) % 50 === 0) console.log(`${stats.ok + stats.none + stats.error}/${jobs.length}`, stats);
  }
}
await Promise.all(Array.from({ length: 4 }, worker));
console.log("done", stats);
