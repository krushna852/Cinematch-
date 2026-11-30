import { RetentionPanel } from "@/components/admin/admin-panels";
import { AdminGuard } from "@/components/admin/guard";
import { AdminPage, DataTable, Section, StatGrid } from "@/components/admin/ui";
import { systemHealth } from "@/lib/services/admin-data";

export const metadata = { title: "System health" };

export default async function HealthPage() {
  return (
    <AdminGuard permission="admin.ops">
      <AdminPage title="System health" intro="Checks the app can perform itself. External services are listed as not verified until a real connection test exists.">
        <Body />
      </AdminPage>
    </AdminGuard>
  );
}

async function Body() {
  const h = await systemHealth();
  return (
    <>
      <StatGrid
        items={[
          { label: "Environment", value: h.appEnv },
          { label: "Data mode", value: h.dataMode },
          { label: "Auth provider", value: h.authProvider },
          { label: "Node.js", value: h.nodeVersion },
          { label: "Uptime (s)", value: h.uptimeSeconds },
        ]}
      />
      <Section title="Checks">
        <DataTable caption="System checks" columns={["Check", "Status"]} rows={Object.entries(h.checks)} />
      </Section>
      <Section title="Local store rows">
        <DataTable caption="Row counts" columns={["Table", "Rows"]} rows={Object.entries(h.tableRows)} />
      </Section>
      <Section title="Data retention">
        <RetentionPanel />
      </Section>
      <Section title="Not verified">
        <ul className="list-disc pl-5 text-sm text-ink-2">
          {h.notVerified.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </Section>
    </>
  );
}
