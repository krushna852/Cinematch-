import { AdminGuard } from "@/components/admin/guard";
import { AnnouncementForm } from "@/components/admin/admin-panels";
import { AdminPage, Section } from "@/components/admin/ui";
import { getAdminRepo } from "@/lib/store/backend";

export const metadata = { title: "Application settings" };

export default async function AdminSettingsPage() {
  return (
    <AdminGuard permission="admin.settings">
      <AdminPage title="Application settings" intro="Settings are validated on the server, rendered as plain text and audited.">
        <Section title="Announcement banner">
          <AnnouncementForm initial={await getAdminRepo().getSetting("announcement") ?? ""} />
        </Section>
      </AdminPage>
    </AdminGuard>
  );
}
