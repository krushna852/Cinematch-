import { AdminGuard } from "@/components/admin/guard";
import { RoleManager } from "@/components/admin/role-manager";
import { getRepo } from "@/lib/store/backend";

export default async function RolesPage() {
  const roles = await getRepo().allRoles();
  return (
    <AdminGuard permission="admin.roles">
      <h1 className="font-display text-3xl font-bold">Admin roles</h1>
      <p className="mt-1 text-sm text-ink-2">Only super admins can grant or revoke roles. The last super admin cannot be removed. Every change is audited.</p>
      <RoleManager />
      <div className="panel mt-6 overflow-x-auto" tabIndex={0} role="region" aria-label="Granted roles (scrollable)">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Granted roles</caption>
          <thead className="text-ink-2">
            <tr>
              <th className="p-3">User</th>
              <th className="p-3">Role</th>
              <th className="p-3">Granted by</th>
            </tr>
          </thead>
          <tbody>
            {roles.map((r) => (
              <tr key={`${r.user_id}-${r.role}`} className="border-t border-line">
                <td className="p-3">{r.user_id}</td>
                <td className="p-3">{r.role}</td>
                <td className="p-3">{r.granted_by ?? "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AdminGuard>
  );
}
