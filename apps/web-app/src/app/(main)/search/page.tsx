import Link from "next/link";
import type { Metadata } from "next";
import { Search } from "lucide-react";
import { PageIntro } from "@/components/layout/page-intro";
import { SearchBox } from "@/components/layout/search-box";
import { MovieGrid } from "@/components/movie/rail";
import { EmptyState, SetupNeeded } from "@/components/states";
import { tryCatalog } from "@/lib/catalog/safe";
import { searchQuery } from "@/lib/http/schemas";

export const metadata: Metadata = { title: "Search" };

export default async function SearchPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const c = tryCatalog();
  if (!c.ok) return <SetupNeeded reason={c.reason} />;
  const raw = Object.fromEntries(Object.entries(await searchParams).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const parsed = searchQuery.safeParse(raw);
  const q: ReturnType<typeof searchQuery.parse> = parsed.success ? parsed.data : {};
  const cat = c.data.adapter;
  const page = cat.search({ ...q, limit: 48 });
  const sp = (extra: Record<string, string | undefined>) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ q: q.q, genres: q.genres?.join(","), yearFrom: q.yearFrom, yearTo: q.yearTo, minRating: q.minRating, minVotes: q.minVotes, sort: q.sort, ...extra })) if (v !== undefined && v !== "") u.set(k, String(v));
    return `/search?${u}`;
  };
  return (
    <div>
      <PageIntro title={q.q ? `Results for “${q.q}”` : "Browse the catalogue"} icon={<Search size={23} />}>
        <div className="mt-2 max-w-xl"><SearchBox key={q.q ?? ""} initial={q.q ?? ""} label="Search the catalogue" /></div>
      </PageIntro>
      <form method="get" action="/search" className="panel grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-6" aria-label="Filters">
        <input type="hidden" name="q" value={q.q ?? ""} />
        {q.minVotes !== undefined ? <input type="hidden" name="minVotes" value={q.minVotes} /> : null}
        <label className="text-sm text-ink-2">
          Genre
          <select name="genres" defaultValue={q.genres?.[0] ?? ""} className="input mt-1">
            <option value="">Any</option>
            {cat.genres().map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        </label>
        <label className="text-sm text-ink-2">
          From year
          <input name="yearFrom" type="number" min={1880} max={2100} defaultValue={q.yearFrom} className="input mt-1" />
        </label>
        <label className="text-sm text-ink-2">
          To year
          <input name="yearTo" type="number" min={1880} max={2100} defaultValue={q.yearTo} className="input mt-1" />
        </label>
        <label className="text-sm text-ink-2">
          Min rating
          <input name="minRating" type="number" step="0.5" min={0} max={5} defaultValue={q.minRating} className="input mt-1" />
        </label>
        <label className="text-sm text-ink-2">
          Sort
          <select name="sort" defaultValue={q.sort ?? ""} className="input mt-1">
            <option value="">{q.q ? "Relevance" : "Popularity"}</option>
            <option value="rating">Rating</option>
            <option value="year">Newest</option>
            <option value="popularity">Popularity</option>
          </select>
        </label>
        <div className="flex flex-wrap items-end gap-2 sm:col-span-2 lg:col-span-1">
          <button className="btn btn-primary min-w-24 flex-1" type="submit">Apply</button>
          <Link href={q.q ? `/search?q=${encodeURIComponent(q.q)}` : "/search"} className="btn btn-ghost">Clear all</Link>
        </div>
      </form>
      <p className="mt-4 text-sm text-ink-2" aria-live="polite" data-testid="result-count">
        {page.total.toLocaleString()} {page.total === 1 ? "title" : "titles"} match your search
      </p>
      <div className="mt-4">
        {page.items.length ? (
          <MovieGrid movies={page.items} surface="search" />
        ) : (
          <EmptyState title="No matches" message="Try a different spelling, remove a filter, or browse what is popular." href="/search" cta="Clear filters" />
        )}
      </div>
      {page.nextOffset !== null ? (
        <p className="mt-6 text-center">
          <Link className="btn btn-secondary" href={sp({ offset: String(page.nextOffset) })}>
            Next {Math.min(48, page.total - page.nextOffset)} titles
          </Link>
        </p>
      ) : null}
    </div>
  );
}
