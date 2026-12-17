import { getDb } from "@/server/db/client";
import { handleWithParams, json, parseParam, parseQuery } from "@/server/http/handler";
import { getProductBySlug } from "@/server/modules/catalog/catalog.query";
import { slugParam, zoneQuery } from "@/server/modules/catalog/catalog.schema";

/** GET: one product with all images and variants. Optional `zone` adds availability. */
export const GET = handleWithParams<{ slug: string }>(async (req, _meta, params) => {
  const { zone } = parseQuery(req, zoneQuery);
  const slug = parseParam(params.slug, slugParam);
  return json({ product: await getProductBySlug(getDb(), slug, zone) });
});
