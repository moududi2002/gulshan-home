import { requirePrincipal } from "@/server/auth/authorize";
import { getDb } from "@/server/db/client";
import { handle, json, parseJson, parseQuery } from "@/server/http/handler";
import { adminWriteActor } from "@/server/modules/catalog/admin-route";
import { adminListProducts, createProduct } from "@/server/modules/catalog/catalog.admin";
import { adminProductListQuery, productCreateInput } from "@/server/modules/catalog/catalog.schema";

/** GET: products incl. inactive, with variants. Query: `q`, `category`, `status`, `page`, `limit`. */
export const GET = handle(async (req) => {
  const db = getDb();
  const principal = await requirePrincipal(db, req, "admin");
  return json(await adminListProducts(db, principal, parseQuery(req, adminProductListQuery)));
});

/** POST: create a product with its variants (and optional images). */
export const POST = handle(async (req, meta) => {
  const { db, actor } = await adminWriteActor(req, meta);
  const input = await parseJson(req, productCreateInput);
  return json({ product: await createProduct(db, actor, input) }, { status: 201 });
});
