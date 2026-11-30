import { AdminGuard } from "@/components/admin/guard";
import { AdminPage, DataTable, Empty, Section, StatGrid } from "@/components/admin/ui";
import { syncStatus } from "@/lib/services/admin-data";

export const metadata = { title: "Metadata sync" };

export default async function SyncPage() {
  return (
    <AdminGuard permission="admin.ops">
      <AdminPage title="Metadata sync" intro="Status of the TMDB enrichment pipeline. The pipeline runs from the command line, never from this page.">
        <Body />
      </AdminPage>
    </AdminGuard>
  );
}

function Body() {
  const s = syncStatus();
  return (
    <>
      <StatGrid
        items={[
          { label: "TMDB token configured", value: s.tokenConfigured ? "Yes" : "No", note: "Never displayed. Stored only in an ignored env file." },
          { label: "Terms acknowledgement set", value: s.termsAcknowledged ? "Yes" : "No", note: "Required before the pipeline will call TMDB." },
          { label: "Records enriched", value: s.enriched },
          { label: "Failed (permanent)", value: s.failedPermanent },
          { label: "Failed (will retry)", value: s.failedTransient },
          { label: "Expired cache records", value: s.expired, note: "TMDB allows caching for up to 6 months." },
        ]}
      />
      <Section title="Licensing">
        <p className="text-sm text-ink-2">{s.termsNote}</p>
      </Section>
      <Section title="Last run">
        {s.lastRun ? (
          <DataTable caption="Last run summary" columns={["Metric", "Value"]} rows={Object.entries(s.lastRun).map(([k, v]) => [k, v])} />
        ) : (
          <Empty>No sync has run yet. Run: {s.howToRun}</Empty>
        )}
      </Section>
      <Section title="Recent failures">
        <DataTable caption="Recent failures" columns={["TMDB id", "MovieLens id", "Reason", "Will retry"]} rows={s.failures.map((f) => [f.tmdbId, f.movieId, f.reason, f.retry ? "yes" : "no"])} />
      </Section>
    </>
  );
}
