import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight, Clapperboard, Compass, Sparkles } from "lucide-react";
import { PageIntro } from "@/components/layout/page-intro";
import { SetupNeeded } from "@/components/states";
import { tryCatalog } from "@/lib/catalog/safe";
import { POOLS, UNAVAILABLE_POOLS } from "@/lib/services/discover";

export const metadata: Metadata = { title: "Discover" };

export default function DiscoverPage() {
  const c = tryCatalog();
  if (!c.ok) return <SetupNeeded reason={c.reason} />;
  const genres = c.data.adapter.genres();
  return (
    <div>
      <PageIntro title="Discover" icon={<Compass size={23} />}>
        <p>Explore by mood, genre, release date or community rating.</p>
      </PageIntro>
      <div className="grid gap-3 sm:grid-cols-2">
        <Link href="/mood" className="recommendation-panel discover-spotlight"><Sparkles aria-hidden /> <span>Find a film by mood</span><ArrowUpRight size={17} aria-hidden /></Link>
        <Link href="/latest" className="panel discover-spotlight"><Clapperboard aria-hidden /> <span>Latest releases</span><ArrowUpRight size={17} aria-hidden /></Link>
      </div>

      <h2 className="font-display mt-8 text-xl font-semibold">Lists</h2>
      <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {POOLS.map((p) => (
          <li key={p.slug}>
            <Link href={`/discover/${p.slug}`} className="panel card-lift discovery-tile block p-5">
              <span className="font-display text-lg font-semibold">{p.title}</span>
              <span className="mt-1 block text-sm text-ink-2">{p.blurb}</span>
            </Link>
          </li>
        ))}
      </ul>

      <h2 className="font-display mt-10 text-xl font-semibold">More ways to explore</h2>
      <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { href: "/collections", t: "Collections", d: "Hidden gems, the 1990s, crime stories.", prefetch: true },
          { href: "/surprise", t: "Surprise me", d: "A random well-rated film.", prefetch: false },
          { href: "/how-it-works", t: "How it works", d: "The scoring rules, with real numbers.", prefetch: true },
        ].map((x) => (
          <li key={x.href}>
            <Link href={x.href} prefetch={x.prefetch} className="panel card-lift discovery-tile block p-5">
              <span className="font-display text-lg font-semibold">{x.t}</span>
              <span className="mt-1 block text-sm text-ink-2">{x.d}</span>
            </Link>
          </li>
        ))}
      </ul>

      <h2 className="font-display mt-10 text-xl font-semibold">By genre</h2>
      <ul className="mt-3 flex flex-wrap gap-2" aria-label="Genres">
        {genres.map((g) => (
          <li key={g}>
            <Link href={`/search?genres=${encodeURIComponent(g)}&minVotes=20`} className="chip inline-flex min-h-11 items-center px-4 text-sm hover:text-ink">
              {g}
            </Link>
          </li>
        ))}
      </ul>

      <h2 className="font-display mt-10 text-xl font-semibold">More discovery lists</h2>
      <ul className="mt-3 grid gap-3 sm:grid-cols-2">
        {UNAVAILABLE_POOLS.map((p) => (
          <li key={p.slug}>
            <Link href={`/discover/${p.slug}`} className="panel block p-4 opacity-80">
              <span className="font-display text-lg font-semibold">{p.title}</span>
              <span className="chip ml-2">not available yet</span>
              <span className="mt-1 block text-sm text-ink-2">{p.needs}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
