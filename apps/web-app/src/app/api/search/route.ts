import { getCatalog } from "@/lib/catalog/dev-catalog";
import { handle, json, parseQuery, rateLimit, clientKey } from "@/lib/http/api";
import { searchQuery } from "@/lib/http/schemas";

export const GET = handle(async (req) => {
  await rateLimit(`search:${clientKey(req)}`, 60, 60);
  const q = parseQuery(req, searchQuery);
  const page = getCatalog().search(q);
  return json({ ...page, items: page.items }, { cache: "public, s-maxage=60, stale-while-revalidate=120" });
});
