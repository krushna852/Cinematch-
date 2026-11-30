import { notFound, redirect } from "next/navigation";
import { slugify } from "@/lib/catalog/text";
import { tryCatalog } from "@/lib/catalog/safe";

/** /movie/123 -> canonical /movie/123/title-year */
export default async function MovieRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const c = tryCatalog();
  const m = c.ok && /^\d{1,9}$/.test(id) ? c.data.adapter.get(Number(id)) : null;
  if (!m) notFound();
  redirect(`/movie/${m.id}/${slugify(m.title, m.year)}`);
}
