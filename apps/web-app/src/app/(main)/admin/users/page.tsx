import { AdminGuard } from "@/components/admin/guard";
import { AdminPage, DataTable, Section, StatGrid } from "@/components/admin/ui";
import { ErasePanel } from "@/components/admin/admin-panels";
import { getAdminRepo } from "@/lib/store/backend";
import { can, getIdentity } from "@/lib/security/identity";

export const metadata = { title: "Users" };

export default async function UsersPage() {
  const id = await getIdentity();
  const s = await getAdminRepo().userSummary();
  return (
    <AdminGuard permission="admin.users">
      <AdminPage title="Users" intro="Aggregate account and session counts. Individual accounts, emails and behaviour are deliberately not listed here.">
        <StatGrid
          items={[
            { label: "Guest profiles", value: s.guests },
            { label: "Guests merged into accounts", value: s.mergedGuests },
            { label: "Active sessions", value: s.activeSessions },
            { label: "Revoked sessions", value: s.revokedSessions },
            { label: "Staff accounts", value: s.staffAccounts },
          ]}
        />
        <Section title="Staff roles">
          <DataTable caption="Role holders" columns={["Role", "Holders"]} rows={s.roleHolders.map((r) => [r.role, r.n])} />
        </Section>
        {can(id, "admin.privacy") ? (
          <Section title="Erase user data (super admin)">
            <p className="mb-3 text-sm text-ink-2">Deletes the events, watchlist, ratings, feedback and watched history of one signed-in user. Roles and sessions are not touched. Audited.</p>
            <ErasePanel />
          </Section>
        ) : null}
      </AdminPage>
    </AdminGuard>
  );
}
