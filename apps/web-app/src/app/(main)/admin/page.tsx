import { AdminGuard } from "@/components/admin/guard";
import { tryCatalog } from "@/lib/catalog/safe";
import { getEnv } from "@/lib/env";
import { getRepo } from "@/lib/store/backend";

function Tile({ label, value, source }: { label: string; value: string; source: string }) {
  return (
    <div className="panel p-4">
      <p className="text-sm text-ink-2">{label}</p>
      <p className="font-display mt-1 text-3xl font-bold tabular-nums">{value}</p>
      <p className="mt-1 text-xs text-ink-3">Source: {source}</p>
    </div>
  );
}

export default async function AdminOverview() {
  return (
    <AdminGuard permission="admin.overview">
      <Overview />
    </AdminGuard>
  );
}

async function Overview() {
  const c = tryCatalog();
  const s = await getRepo().stats();
  const total = c.ok ? c.data.movies.length : 0;
  const withPoster = c.ok ? c.data.movies.filter((m) => m.posterPath).length : 0;
  return (
    <div>
      <h1 className="font-display text-3xl font-bold">Overview</h1>
      <p className="mt-1 text-sm text-ink-2">
        Data mode: {getEnv().DATA_MODE}. Empty values mean no data yet; nothing here is sample data.
      </p>
      <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <Tile label="Catalogue size" value={total.toLocaleString()} source="MovieLens catalogue" />
        <Tile label="Real poster coverage" value={total ? `${((100 * withPoster) / total).toFixed(1)}%` : "n/a"} source="posterPath present (TMDB enrichment not run)" />
        <Tile label="Visual card coverage" value="100%" source="branded SVG fallback guarantees a visual" />
        <Tile label="Recorded events" value={s.events.toLocaleString()} source="local dev store" />
        <Tile label="Events (24 h)" value={s.eventsLast24h.toLocaleString()} source="local dev store" />
        <Tile label="Distinct subjects" value={s.subjects.toLocaleString()} source="guests + users in local dev store" />
        <Tile label="Watchlist items" value={s.watchlistItems.toLocaleString()} source="local dev store" />
        <Tile label="Ratings" value={s.ratings.toLocaleString()} source="local dev store" />
        <Tile label="Audit entries" value={s.auditEntries.toLocaleString()} source="local dev store" />
      </div>
      <section className="panel mt-8 p-5" aria-labelledby="na">
        <h2 id="na" className="font-semibold">
          Not available yet
        </h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink-2">
          <li>Database size vs quota, DAU/WAU: need the InsForge dev project and accumulated real traffic.</li>
          <li>TMDB sync, trailer health, API latency: need a TMDB token and the sync service (not built yet).</li>
          <li>User management, privacy requests, catalogue editing: not implemented yet (see Remaining Work).</li>
        </ul>
      </section>
    </div>
  );
}
