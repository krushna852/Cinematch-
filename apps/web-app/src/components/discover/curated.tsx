import Link from "next/link";
import { notFound } from "next/navigation";
import { Clapperboard, Sparkles } from "lucide-react";
import { PageIntro } from "@/components/layout/page-intro";
import { MovieGrid } from "@/components/movie/rail";
import { SetupNeeded } from "@/components/states";
import { tryCatalog } from "@/lib/catalog/safe";
import { curate, curatedBySlug, type CuratedDef } from "@/lib/services/curation";

const PAGE_SIZE = 48;

export function CuratedHub({ title, intro, base, defs }: { title: string; intro: string; base: string; defs: CuratedDef[] }) {
  return (
    <div>
      <PageIntro title={title} icon={base === "/mood" ? <Sparkles size={23} /> : <Clapperboard size={23} />} tone={base === "/mood" ? "recommendation" : "discovery"}>{intro}</PageIntro>
      <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {defs.map((d) => (
          <li key={d.slug}>
            <Link href={`${base}/${d.slug}`} className="panel card-lift discovery-tile block p-5">
              <span className="font-display text-lg font-semibold">{d.title}</span>
              <span className="mt-1 block text-sm text-ink-2">{d.blurb}</span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-8">
        <a href="/surprise" className="btn btn-secondary" data-testid="surprise-link">
          Surprise me
        </a>
      </p>
    </div>
  );
}

export function CuratedPage({ kind, slug, page }: { kind: CuratedDef["kind"]; slug: string; page?: string }) {
  const def = curatedBySlug(kind, slug);
  if (!def) notFound();
  const c = tryCatalog();
  if (!c.ok) return <SetupNeeded reason={c.reason} />;
  const pageNo = Math.min(Math.max(Number.parseInt(page ?? "1", 10) || 1, 1), 200);
  const all = curate(def, c.data.movies, c.data.popHat);
  const items = all.slice((pageNo - 1) * PAGE_SIZE, pageNo * PAGE_SIZE);
  const base = kind === "mood" ? "/mood" : "/collections";
  return (
    <div>
      <PageIntro title={def.title} tone={kind === "mood" ? "recommendation" : "discovery"}>
        <p data-testid="curated-blurb">{def.blurb}</p>
        <p className="mt-1 text-sm">MovieLens selection with at least {def.minVotes} ratings{def.minRating ? ` and an average of ${def.minRating} or higher` : ""}. {all.length.toLocaleString()} titles · Page {pageNo}</p>
      </PageIntro>
      <div className="mt-6">
        {items.length ? <MovieGrid movies={items} surface={`${kind}-${def.slug}`} heading={`${def.title} films`} /> : <p className="text-ink-2" data-testid="curated-empty">No titles match this rule on this page.</p>}
      </div>
      <nav aria-label="Pagination" className="mt-8 flex justify-center gap-3">
        {pageNo > 1 ? <Link className="btn btn-secondary" href={`${base}/${def.slug}?page=${pageNo - 1}`}>Previous</Link> : null}
        {pageNo * PAGE_SIZE < all.length ? <Link className="btn btn-secondary" href={`${base}/${def.slug}?page=${pageNo + 1}`}>Next</Link> : null}
      </nav>
    </div>
  );
}
