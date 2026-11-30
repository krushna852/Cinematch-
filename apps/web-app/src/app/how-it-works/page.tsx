import { PageIntro } from "@/components/layout/page-intro";
import type { Metadata } from "next";
import { DEFAULT_CONFIG, eventWeight } from "@/lib/ranking/ranker";
import { MODEL_VERSION } from "@/lib/services/feed";

export const metadata: Metadata = { title: "How recommendations work" };

const EVENTS: [string, string, number | undefined][] = [
  ["Click on a card", "click", undefined],
  ["Open a details page", "detail_view", undefined],
  ["Play a trailer", "trailer_play", undefined],
  ["Like", "like", undefined],
  ["Add to watchlist", "watchlist_add", undefined],
  ["Mark as watched", "watched", undefined],
  ["Rate 5 stars", "rate", 5],
  ["Rate 0.5 stars", "rate", 0.5],
  ["Dislike", "dislike", undefined],
  ["Not interested", "not_interested", undefined],
];

export default function HowItWorksPage() {
  const c = DEFAULT_CONFIG;
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageIntro title="How recommendations work" tone="recommendation" />
      <p className="text-ink-2">
        The numbers on this page are read from the running code, not typed in by hand. Model version: <code>{MODEL_VERSION}</code>.
      </p>

      <section aria-labelledby="h-signals">
        <h2 id="h-signals" className="font-display text-xl font-semibold">1. What counts as a signal</h2>
        <p className="mt-1 text-ink-2">Each action adds a signed weight to your interest profile. Newer actions count more because older ones fade.</p>
        <div className="panel mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Event weights used by the ranker</caption>
            <thead>
              <tr className="text-ink-3">
                <th scope="col" className="p-3">Action</th>
                <th scope="col" className="p-3">Weight</th>
              </tr>
            </thead>
            <tbody>
              {EVENTS.map(([label, type, value]) => (
                <tr key={label} className="border-t border-line">
                  <td className="p-3">{label}</td>
                  <td className="p-3 tabular-nums" data-testid={`weight-${type}${value ? `-${value}` : ""}`}>
                    {eventWeight(type, value)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="h-score">
        <h2 id="h-score" className="font-display text-xl font-semibold">2. How a film is scored</h2>
        <p className="mt-1 text-ink-2">
          Film text features (genres and title terms, weighted with TF-IDF) are compared with your profile using cosine similarity. The score is{" "}
          <strong>
            {c.wPos} × similarity to what you liked − {c.wNeg} × similarity to what you rejected + {c.wPop} × popularity prior
          </strong>
          . With fewer than {c.coldBlendN} positive signals the score blends toward popularity, so new visitors see popular picks.
        </p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-ink-2">
          <li>Time decay: half-life of {c.tauHours} hours, plus a per-position order decay of {c.orderDecay}.</li>
          <li>Diversity: results are re-ranked with MMR (λ = 0.7) so the list is not ten near-copies.</li>
          <li>Exploration: about 10% of slots are quality-filtered titles outside your usual taste, labelled &ldquo;Exploring something new&rdquo;.</li>
          <li>Hidden and watched titles are removed.</li>
        </ul>
      </section>

      <section aria-labelledby="h-honest">
        <h2 id="h-honest" className="font-display text-xl font-semibold">3. What this does not do</h2>
        <ul className="mt-1 list-disc space-y-1 pl-5 text-ink-2">
          <li>It uses no demographic data. Guest recommendations are tied to a random cookie.</li>
          <li>In offline testing on MovieLens, simple popularity and user-based collaborative filtering score higher than this hybrid; the full comparison is in the project report.</li>
          <li>It is classical machine learning, not a neural model, and not an editorial service.</li>
        </ul>
      </section>
    </div>
  );
}
