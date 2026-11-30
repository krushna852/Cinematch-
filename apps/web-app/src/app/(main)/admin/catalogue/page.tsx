import { AdminGuard } from "@/components/admin/guard";
import { AdminPage, DataTable, Section, StatGrid } from "@/components/admin/ui";
import { tryCatalog } from "@/lib/catalog/safe";
import { catalogueSummary } from "@/lib/services/admin-data";

export const metadata = { title: "Catalogue" };

export default async function CataloguePage() {
  return (
    <AdminGuard permission="admin.catalog">
      <AdminPage title="Catalogue" intro="Read-only view of the film catalogue. Editing is not offered because the source is the MovieLens dataset, not a managed database.">
        <Body />
      </AdminPage>
    </AdminGuard>
  );
}

function Body() {
  const c = tryCatalog();
  if (!c.ok)
    return (
      <p className="text-sm text-ink-2" data-testid="admin-empty">
        {c.reason}
      </p>
    );
  const s = catalogueSummary();
  return (
    <>
      <StatGrid
        items={[
          { label: "Movies", value: s.movies, note: s.source },
          { label: "With release year", value: s.withYear, note: s.yearRange ? `${s.yearRange[0]} to ${s.yearRange[1]}` : undefined },
          { label: "With a real TMDB poster", value: s.withRealPoster, note: "0 until TMDB enrichment has run" },
        ]}
      />
      <Section title="Genres">
        <DataTable caption="Movies per genre" columns={["Genre", "Movies"]} rows={s.genres.map((g) => [g.genre, g.n])} />
      </Section>
      <Section title="Most rated titles">
        <DataTable caption="Most rated titles" columns={["Title", "Year", "Ratings"]} rows={s.topByRatings.map((m) => [m.title, m.year ?? "-", m.ratings])} />
      </Section>
    </>
  );
}
