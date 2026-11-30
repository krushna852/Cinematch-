import { AdminGuard } from "@/components/admin/guard";
import { AdminPage, DataTable, Empty, Section, StatGrid } from "@/components/admin/ui";
import { mediaHealth } from "@/lib/services/admin-data";

export const metadata = { title: "Poster and trailer health" };

export default async function MediaPage() {
  return (
    <AdminGuard permission="admin.media">
      <AdminPage title="Poster and trailer health" intro="Real artwork coverage from TMDB records, reported separately from the branded fallback that keeps every card visual.">
        <Body />
      </AdminPage>
    </AdminGuard>
  );
}

function Body() {
  const m = mediaHealth();
  if (!m.hasData) return <Empty>No TMDB records yet, so real poster and trailer coverage is unknown. Every card currently uses the branded fallback.</Empty>;
  const pct = (v: number | null) => (v === null ? "n/a" : `${v}%`);
  return (
    <>
      <StatGrid
        items={[
          { label: "Records checked", value: m.records },
          { label: "Real poster coverage", value: pct(m.poster.pct), note: `${m.poster.with.toLocaleString()} records` },
          { label: "Backdrop coverage", value: pct(m.backdrop.pct), note: `${m.backdrop.with.toLocaleString()} records` },
          { label: "Trailer coverage", value: pct(m.trailer.pct), note: `${m.trailer.with.toLocaleString()} records` },
          { label: "Need the branded fallback", value: m.visualFallbackNeeded },
          { label: "Release-year mismatches vs MovieLens", value: m.yearMismatches, note: "Possible wrong TMDB match" },
        ]}
      />
      <Section title="Titles without a poster">
        <DataTable caption="Titles without a poster" columns={["MovieLens id", "Title"]} rows={m.missingPoster.map((r) => [r.movieId, r.title])} />
      </Section>
    </>
  );
}
