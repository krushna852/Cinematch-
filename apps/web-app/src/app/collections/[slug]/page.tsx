import type { Metadata } from "next";
import { CuratedPage } from "@/components/discover/curated";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { curatedBySlug } = await import("@/lib/services/curation");
  return { title: curatedBySlug("collection", (await params).slug)?.title ?? "Collection" };
}

export default async function CollectionDetail({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ page?: string }> }) {
  return <CuratedPage kind="collection" slug={(await params).slug} page={(await searchParams).page} />;
}
