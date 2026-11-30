import { AdminGuard } from "@/components/admin/guard";
import { AdminPage, DataTable, Empty, Section, fmtTime } from "@/components/admin/ui";
import { getAdminRepo } from "@/lib/store/backend";

export const metadata = { title: "Privacy requests" };

export default async function PrivacyPage() {
  const repo = getAdminRepo();
  const rows = await repo.privacyRequests(100);
  const counts = await repo.privacyCounts();
  return (
    <AdminGuard permission="admin.privacy">
      <AdminPage title="Privacy requests" intro="Exports, history clears and admin erasures. All are fulfilled immediately by the app; subjects appear only as one-way hashes.">
        <Section title="Counts">
          {counts.length ? <DataTable caption="Requests by kind" columns={["Kind", "Count"]} rows={counts.map((c) => [c.kind, c.n])} /> : <Empty>No privacy requests yet.</Empty>}
        </Section>
        <Section title="Recent requests">
          <DataTable caption="Recent privacy requests" columns={["Time", "Kind", "Status", "Subject hash"]} rows={rows.map((r) => [fmtTime(r.created_at), r.kind, r.status, r.subject_hash])} />
        </Section>
      </AdminPage>
    </AdminGuard>
  );
}
