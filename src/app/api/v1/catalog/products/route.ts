import { getDb } from "@/server/db/client";
import { handle, json, parseQuery } from "@/server/http/handler";
import { consumeRateLimit } from "@/server/http/rate-limit";
import { listProducts } from "@/server/modules/catalog/catalog.query";
import { productListQuery } from "@/server/modules/catalog/catalog.schema";

/** Text search is the expensive query, so it is limited per IP. */
const SEARCH_LIMIT = { limit: 60, windowSeconds: 60 };

/**
 * GET: public product list. Query: `category` (slug, includes sub-categories), `q` (search),
 * `zone` (zone code, adds per-variant availability), `page`, `limit`.
 */
export const GET = handle(async (req, meta) => {
  const query = parseQuery(req, productListQuery);
  const db = getDb();
  if (query.q)
    await consumeRateLimit(db, { key: `catalog_search:ip:${meta.ip ?? "unknown"}`, ...SEARCH_LIMIT });
  return json(await listProducts(db, query));
});
