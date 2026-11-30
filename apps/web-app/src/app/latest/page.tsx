import type { Metadata } from "next";
import { CalendarDays } from "lucide-react";
import { PageIntro } from "@/components/layout/page-intro";
import { RecentReleases } from "@/components/movie/recent-releases";
import { EmptyState } from "@/components/states";
import { getFreshRecentSnapshot } from "@/lib/latest/snapshot";
import { getRecentFilms } from "@/lib/latest/wikidata";

export const metadata: Metadata = { title: "Latest releases" };

export default async function LatestPage() {
  const snapshot = getFreshRecentSnapshot();
  const feed = snapshot ?? await getRecentFilms();
  return (
    <>
      <PageIntro title="Latest releases" icon={<CalendarDays size={23} />}>
        Browse recent film releases recorded by Wikidata. Dates may vary by region.
      </PageIntro>
      {feed.items.length ? <RecentReleases films={feed.items} updatedAt={feed.updatedAt} grid /> : (
        <EmptyState title="Release calendar unavailable" message="Try again later or explore popular films from the catalogue." href="/discover/popular" />
      )}
    </>
  );
}
