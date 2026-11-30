import type { Metadata } from "next";
import Link from "next/link";
import { Compass, Sparkles } from "lucide-react";
import { PageIntro } from "@/components/layout/page-intro";
import { FeedList } from "@/components/movie/feed-list";
import { SetupNeeded } from "@/components/states";
import { tryCatalog } from "@/lib/catalog/safe";
import { getIdentity } from "@/lib/security/identity";
import { buildFeed } from "@/lib/services/feed";

export const metadata: Metadata = { title: "For You" };

export default async function FeedPage() {
  const c = tryCatalog();
  if (!c.ok) return <SetupNeeded reason={c.reason} />;
  const feed = await buildFeed(await getIdentity(), { limit: 24 });
  return (
    <div>
      <PageIntro title="For you" icon={<Sparkles size={23} />} tone="recommendation">
        <p>See why each film was picked and shape your feed with the films you like.</p>
        <Link href="/mood" className="btn btn-secondary mt-3"><Compass size={17} aria-hidden /> Browse by mood</Link>
      </PageIntro>
      <FeedList
        initial={feed.items.map((i) => ({ movie: i.movie, reasonText: i.reasonText, reasonCode: i.reasonCode }))}
        personalised={feed.personalised}
      />
    </div>
  );
}
