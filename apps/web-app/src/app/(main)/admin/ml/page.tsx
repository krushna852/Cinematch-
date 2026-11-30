import { AdminGuard } from "@/components/admin/guard";
import { StatePanel } from "@/components/states";
import { loadEvaluation } from "@/lib/services/evaluation";

export default async function MlPage() {
  return (
    <AdminGuard permission="admin.ml">
      <Ml />
    </AdminGuard>
  );
}

function Ml() {
  const ev = loadEvaluation();
  if (!ev)
    return (
      <StatePanel title="No evaluation results">
        Run <code>python -m evaluation.evaluate</code> to generate them.
      </StatePanel>
    );
  const rows = Object.entries(ev.test_results);
  const max = Math.max(...rows.map(([, r]) => r["NDCG@10"].ci95[1]), 0.001);
  const p = ev.protocol as Record<string, unknown>;
  return (
    <div>
      <h1 className="font-display text-3xl font-bold">ML evaluation</h1>
      <p className="mt-1 text-sm text-ink-2">
        Offline, {String(p.split)} on {ev.dataset}; {String(p.eligible_users)} eligible users; positives = rating ≥ {String(p.positive_threshold)}. Values are the measured results; the line marks the 95% bootstrap
        confidence interval over users.
      </p>
      <figure className="panel mt-6 p-4" aria-labelledby="cap">
        <figcaption id="cap" className="mb-3 font-semibold">
          NDCG@10 by system (test window)
        </figcaption>
        <ul className="space-y-2">
          {rows.map(([name, r]) => (
            <li key={name} className="grid grid-cols-[1fr_56px] items-center gap-x-3 gap-y-1 text-sm sm:grid-cols-[minmax(110px,220px)_1fr_64px]">
              <span className="col-span-2 text-ink-2 sm:col-span-1">{name}</span>
              <span className="relative block h-5 rounded bg-surface-2" role="img" aria-label={`${name}: NDCG@10 ${r["NDCG@10"].mean.toFixed(4)}`}>
                <span className="absolute inset-y-0 left-0 rounded bg-primary" style={{ width: `${(100 * r["NDCG@10"].mean) / max}%` }} />
                <span
                  className="absolute top-1/2 h-0.5 -translate-y-1/2 bg-ink"
                  style={{ left: `${(100 * r["NDCG@10"].ci95[0]) / max}%`, width: `${(100 * (r["NDCG@10"].ci95[1] - r["NDCG@10"].ci95[0])) / max}%` }}
                />
              </span>
              <span className="tabular-nums">{r["NDCG@10"].mean.toFixed(4)}</span>
            </li>
          ))}
        </ul>
      </figure>
      <div className="panel mt-6 overflow-x-auto" tabIndex={0} role="region" aria-label="All metrics by system (scrollable)">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">All metrics by system</caption>
          <thead className="text-ink-2">
            <tr>
              <th className="p-3">System</th>
              <th className="p-3">P@10</th>
              <th className="p-3">R@10</th>
              <th className="p-3">NDCG@10</th>
              <th className="p-3">Coverage@10</th>
              <th className="p-3">Diversity</th>
              <th className="p-3">Novelty</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([name, r]) => (
              <tr key={name} className="border-t border-line tabular-nums">
                <td className="p-3">{name}</td>
                <td className="p-3">{r["P@10"].mean.toFixed(4)}</td>
                <td className="p-3">{r["R@10"].mean.toFixed(4)}</td>
                <td className="p-3">{r["NDCG@10"].mean.toFixed(4)}</td>
                <td className="p-3">{r["coverage@10"].toFixed(3)}</td>
                <td className="p-3">{r["diversity_ild@10"].toFixed(3)}</td>
                <td className="p-3">{r["novelty@10"].toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <section className="panel mt-6 p-5">
        <h2 className="font-semibold">Interpretation and limits</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink-2">
          <li>
            Hybrid minus TF-IDF baseline, paired NDCG@10: {ev.paired_hybrid_vs_tfidf_ndcg10.mean_diff.toFixed(4)} (95% CI {ev.paired_hybrid_vs_tfidf_ndcg10.ci95.map((x) => x.toFixed(4)).join(" to ")}).
          </li>
          <li>Content features are MovieLens genres, user tags and title tokens only, so content-only rankers are weak on this small dataset; popularity and collaborative filtering score higher. Reported as measured.</li>
          <li>MovieLens ratings are a proxy for clicks, and popularity priors use every user&apos;s training window. Latency shown is the Python reference, not the production TypeScript ranker.</li>
        </ul>
      </section>
    </div>
  );
}
