import { AdminGuard } from "@/components/admin/guard";
import { AdminPage, DataTable, Empty, Section } from "@/components/admin/ui";
import { modelRegistry } from "@/lib/services/admin-data";

export const metadata = { title: "Model registry" };

export default async function ModelsPage() {
  return (
    <AdminGuard permission="admin.ml">
      <AdminPage title="Model registry" intro="What is running, and which offline experiments exist. Read from the code and the committed evaluation files.">
        <Body />
      </AdminPage>
    </AdminGuard>
  );
}

function Body() {
  const m = modelRegistry();
  return (
    <>
      <Section title="Active model">
        <DataTable caption="Active model" columns={["Field", "Value"]} rows={[["Version", m.active.version], ["Kind", m.active.kind], ["Source", m.active.source]]} />
      </Section>
      <Section title="Selected configuration (committed evaluation)">
        {m.evaluation ? <DataTable caption="Selected configuration" columns={["Parameter", "Value"]} rows={Object.entries(m.evaluation.selectedConfig).map(([k, v]) => [k, String(v)])} /> : <Empty>No evaluation results file found.</Empty>}
      </Section>
      <Section title="Follow-up ablation study">
        {m.ablation ? (
          <DataTable caption="Ablation finals (test NDCG@10)" columns={["System", "NDCG@10"]} rows={Object.entries(m.ablation.finalsTestNdcg10).map(([k, v]) => [k, v.toFixed(4)])} />
        ) : (
          <Empty>The ablation study has not been run (python -m evaluation.ablation_study).</Empty>
        )}
      </Section>
      <Section title="Promotion">
        <p className="text-sm text-ink-2">{m.promotion}</p>
      </Section>
    </>
  );
}
