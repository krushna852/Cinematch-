import type { Metadata } from "next";
import { CuratedHub } from "@/components/discover/curated";
import { COLLECTIONS } from "@/lib/services/curation";

export const metadata: Metadata = { title: "Collections" };

export default function CollectionsPage() {
  return <CuratedHub title="Collections" intro="Rule-based collections built from MovieLens data. Each page states exactly how its list was selected." base="/collections" defs={COLLECTIONS} />;
}
