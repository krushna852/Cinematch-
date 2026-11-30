import { handle, json, parseQuery, rateLimit, readContext, clientKey } from "@/lib/http/api";
import { feedQuery } from "@/lib/http/schemas";
import { buildFeed } from "@/lib/services/feed";

export const GET = handle(async (req) => {
  const identity = await readContext(req);
  await rateLimit(`feed:${identity.subject ?? clientKey(req)}`, 60, 60);
  const { limit } = parseQuery(req, feedQuery);
  const feed = await buildFeed(identity, { limit });
  return json({ ...feed, items: feed.items.map((i) => ({ ...i, movie: i.movie })) });
});
