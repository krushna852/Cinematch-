import type { Metadata } from "next";
import { CuratedPage } from "@/components/discover/curated";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { curatedBySlug } = await import("@/lib/services/curation");
  return { title: curatedBySlug("mood", (await params).slug)?.title ?? "Mood" };
}

export default async function MoodDetail({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ page?: string }> }) {
  return <CuratedPage kind="mood" slug={(await params).slug} page={(await searchParams).page} />;
}
