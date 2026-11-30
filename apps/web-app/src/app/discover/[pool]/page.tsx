import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageIntro } from "@/components/layout/page-intro";
import { MovieGrid } from "@/components/movie/rail";
import { SetupNeeded, StatePanel } from "@/components/states";
import { tryCatalog } from "@/lib/catalog/safe";
import { poolBySlug, unavailableBySlug } from "@/lib/services/discover";

const PAGE_SIZE = 48;

export async function generateMetadata({ params }: { params: Promise<{ pool: string }> }): Promise<Metadata> {
  const { pool } = await params;
  const t = poolBySlug(pool)?.title ?? unavailableBySlug(pool)?.title;
  return { title: t ?? "Discover" };
}

export default async function PoolPage({ params, searchParams }: { params: Promise<{ pool: string }>; searchParams: Promise<{ page?: string }> }) {
  const { pool } = await params;
  const unavailable = unavailableBySlug(pool);
  if (unavailable) {
    return (
      <StatePanel page title={`${unavailable.title} is not available yet`} action={<Link href="/discover" className="btn btn-primary">Back to Discover</Link>}>
        <span data-testid="pool-unavailable">{unavailable.needs}</span>
      </StatePanel>
    );
  }
  const def = poolBySlug(pool);
  if (!def) notFound();
  const c = tryCatalog();
  if (!c.ok) return <SetupNeeded reason={c.reason} />;
  const pageNo = Math.min(Math.max(Number.parseInt((await searchParams).page ?? "1", 10) || 1, 1), 200);
  const res = c.data.adapter.search({ ...def.filters, limit: PAGE_SIZE, offset: (pageNo - 1) * PAGE_SIZE });
  return (
    <div>
      <PageIntro title={def.title}>
        <p data-testid="pool-blurb">{def.blurb}</p>
        <p className="mt-1 text-sm">{res.total.toLocaleString()} titles · Page {pageNo}</p>
      </PageIntro>
      <div className="mt-6">
        <MovieGrid movies={res.items} surface={`discover-${def.slug}`} heading={`${def.title} films`} />
      </div>
      <nav aria-label="Pagination" className="mt-8 flex justify-center gap-3">
        {pageNo > 1 ? (
          <Link className="btn btn-secondary" href={`/discover/${def.slug}?page=${pageNo - 1}`}>
            Previous
          </Link>
        ) : null}
        {res.nextOffset !== null ? (
          <Link className="btn btn-secondary" href={`/discover/${def.slug}?page=${pageNo + 1}`}>
            Next
          </Link>
        ) : null}
      </nav>
    </div>
  );
}
