import { Suspense } from "react";
import Link from "next/link";
import { Clapperboard, Compass, Shuffle, Sparkles } from "lucide-react";
import { InstallButton, InstallCard } from "@/components/layout/app-install";
import { CinemaEntrance } from "@/components/layout/cinema-entrance";
import { FeaturedDiscovery } from "@/components/movie/featured-discovery";
import { MovieShowcase } from "@/components/movie/movie-showcase";
import { Rail } from "@/components/movie/rail";
import { TrendingRail } from "@/components/movie/trending-rail";
import { SetupNeeded } from "@/components/states";
import { tryCatalog } from "@/lib/catalog/safe";
import { getFreshRecentSnapshot } from "@/lib/latest/snapshot";
import { getIdentity } from "@/lib/security/identity";
import { buildFeed, buildHomeRails } from "@/lib/services/feed";

const railLinks: Record<string, string> = { popular: "/discover/popular", modern: "/discover/modern", classics: "/discover/classics" };

export default async function HomePage() {
  const catalogue = tryCatalog();
  if (!catalogue.ok) return <SetupNeeded reason={catalogue.reason} />;
  const identity = await getIdentity();
  const { hero, rails } = buildHomeRails();
  const feed = identity.subject ? await buildFeed(identity, { limit: 20 }) : null;
  const forYou = feed?.personalised ? feed : null;
  const showcase = rails.find((rail) => rail.id === "popular")?.items.slice(0, 7) ?? hero;
  return (
    <>
      <CinemaEntrance />
      <FeaturedDiscovery classics={hero} initial={getFreshRecentSnapshot()}>
        <nav className="home-paths" aria-label="Explore CineMatch">
          <Link href="/discover" className="home-path"><Compass size={19} aria-hidden /> Discover films</Link>
          <Link href="/mood" className="home-path" data-tone="recommendation"><Sparkles size={19} aria-hidden /> Browse by mood</Link>
          <Link href="/collections" className="home-path"><Clapperboard size={19} aria-hidden /> Collections</Link>
          <Link href="/surprise" prefetch={false} className="home-path"><Shuffle size={19} aria-hidden /> Surprise me</Link>
        </nav>
        <div className="home-install-mobile"><InstallButton hideWhenInstalled /></div>
        <MovieShowcase movies={showcase} />
      </FeaturedDiscovery>
      <Suspense fallback={null}>
        <TrendingRail />
      </Suspense>
      {forYou ? (
        <Rail id="for-you" title="For you" movies={forYou.items.map((item) => item.movie)} surface="home-for-you" href="/feed"
          reasons={Object.fromEntries(forYou.items.map((item) => [item.movie.id, item.reasonText]))} />
      ) : null}
      {rails.map((rail) => (
        <Rail key={rail.id} id={rail.id} title={rail.title} movies={rail.items} surface={`home-${rail.id}`} href={railLinks[rail.id]} />
      ))}
      <InstallCard />
    </>
  );
}
