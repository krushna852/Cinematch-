import { AdminGuard } from "@/components/admin/guard";
import { AdminPage, DataTable, Empty, Section } from "@/components/admin/ui";
import { engagementSummary, searchSummary } from "@/lib/services/admin-data";

export const metadata = { title: "Analytics" };

export default async function AnalyticsPage() {
  return (
    <AdminGuard permission="admin.analytics">
      <AdminPage title="Search and engagement analytics" intro="Aggregates from recorded events. Empty means no traffic yet; nothing here is sample data.">
        <Body />
      </AdminPage>
    </AdminGuard>
  );
}

async function Body() {
  const e = await engagementSummary();
  const s = await searchSummary();
  return (
    <>
      <Section title="Events by type (last 7 days)">
        {e.byType.length === 0 ? <Empty>No events recorded in the last 7 days.</Empty> : <DataTable caption="Events by type" columns={["Type", "Events", "Distinct visitors"]} rows={e.byType.map((r) => [r.type, r.n, r.subjects])} />}
      </Section>
      <Section title="Events per day (last 14 days)">
        {e.perDay.length === 0 ? <Empty>No events recorded.</Empty> : <DataTable caption="Events per day" columns={["Day", "Events"]} rows={e.perDay.map((r) => [r.day, r.n])} />}
      </Section>
      <Section title="Events by surface (last 7 days)">
        {e.bySurface.length === 0 ? <Empty>No events recorded.</Empty> : <DataTable caption="Events by surface" columns={["Surface", "Events"]} rows={e.bySurface.map((r) => [r.surface, r.n])} />}
      </Section>
      <Section title="Search result clicks (last 30 days)">
        <p className="mb-3 text-sm text-ink-2">{s.note}</p>
        {s.searchClicks.length === 0 ? <Empty>No search result clicks recorded.</Empty> : <DataTable caption="Search clicks by surface" columns={["Surface", "Clicks"]} rows={s.searchClicks.map((r) => [r.surface, r.n])} />}
      </Section>
    </>
  );
}
