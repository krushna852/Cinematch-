import { PageIntro } from "@/components/layout/page-intro";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "About" };

export default function AboutPage() {
  return (
    <div className="prose-invert mx-auto max-w-2xl space-y-4">
      <PageIntro title="About CineMatch AI" />
      <p className="text-ink-2">
        CineMatch AI is a movie discovery and recommendation platform built as a B.Sc. Data Science machine-learning project. Anyone can browse as a guest. Every click updates a
        recency-weighted interest profile, and the &ldquo;For you&rdquo; feed re-ranks with a reason for each pick.
      </p>
      <h2 className="font-display text-xl font-semibold">How recommendations work</h2>
      <ul className="list-disc space-y-1 pl-5 text-ink-2">
        <li>Offline (Python, scikit-learn): TF-IDF and CountVectorizer features, cosine similarity, top-K neighbours.</li>
        <li>Online (TypeScript): an interest vector from weighted, time-decayed events, a popularity prior, negative feedback, MMR diversity re-ranking and a small exploration share.</li>
        <li>This is classical machine learning, not deep learning. Evaluation results and their limitations are documented in the project report and the admin ML page.</li>
      </ul>
      <p className="text-ink-2">CineMatch AI recommends films. It never hosts or streams films.</p>
      <p className="text-sm text-ink-2">
        CineMatch AI uses Trakt but is not endorsed or certified by Trakt. Catalogue data is from MovieLens (GroupLens); release dates are from Wikidata. See <Link href="/credits" className="inline-flex min-h-11 items-center underline">Credits</Link>.
      </p>
    </div>
  );
}
