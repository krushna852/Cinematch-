import { AdminGuard } from "@/components/admin/guard";
import { getRepo } from "@/lib/store/backend";

export default async function AuditPage() {
  const logs = await getRepo().auditLogs(100);
  return (
    <AdminGuard permission="admin.audit">
      <h1 className="font-display text-3xl font-bold">Audit log</h1>
      <p className="mt-1 text-sm text-ink-2">Append-only record of privileged and security-relevant actions.</p>
      <div className="panel mt-6 overflow-x-auto" tabIndex={0} role="region" aria-label="Audit log entries (scrollable)">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Audit log entries, newest first</caption>
          <thead className="text-ink-2">
            <tr>
              <th className="p-3">Time (UTC)</th>
              <th className="p-3">Actor</th>
              <th className="p-3">Action</th>
              <th className="p-3">Target</th>
            </tr>
          </thead>
          <tbody>
            {logs.map((a) => (
              <tr key={a.id} className="border-t border-line">
                <td className="p-3 tabular-nums">{new Date(a.created_at * 1000).toISOString().replace("T", " ").slice(0, 19)}</td>
                <td className="p-3">{a.actor}</td>
                <td className="p-3">{a.action}</td>
                <td className="p-3">{a.target_type ? `${a.target_type}:${a.target_id}` : "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {logs.length === 0 ? <p className="p-4 text-ink-2">No audit entries yet.</p> : null}
      </div>
    </AdminGuard>
  );
}
