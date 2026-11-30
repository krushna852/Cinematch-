import type { Metadata } from "next";
import { CuratedHub } from "@/components/discover/curated";
import { MOODS } from "@/lib/services/curation";

export const metadata: Metadata = { title: "Browse by mood" };

export default function MoodPage() {
  return <CuratedHub title="Browse by mood" intro="Pick a feeling. Each mood is a transparent rule over genres and rating statistics, not a machine-learning prediction." base="/mood" defs={MOODS} />;
}
