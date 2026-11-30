import { AdminGuard } from "@/components/admin/guard";
import { FlagToggles } from "@/components/admin/admin-panels";
import { AdminPage } from "@/components/admin/ui";
import { flagState } from "@/lib/services/flags";

export const metadata = { title: "Feature flags" };

export default async function FlagsPage() {
  return (
    <AdminGuard permission="admin.settings">
      <AdminPage title="Feature flags" intro="Only flags that real code reads are listed. Changes apply to the next request and are audited.">
        <FlagToggles flags={await flagState()} />
      </AdminPage>
    </AdminGuard>
  );
}
