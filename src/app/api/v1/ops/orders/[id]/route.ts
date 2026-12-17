import { requirePrincipal } from "@/server/auth/authorize";
import { getDb } from "@/server/db/client";
import { handleWithParams, json, parseParam } from "@/server/http/handler";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { getOpsOrder } from "@/server/modules/orders/ops-orders.query";

/** GET: one order for operations (lines, stores, substitutions, riders, next moves). */
export const GET = handleWithParams<{ id: string }>(async (req, _meta, params) => {
  const id = parseParam(params.id, idParam);
  const db = getDb();
  const principal = await requirePrincipal(db, req, "ops");
  return json({ order: await getOpsOrder(db, principal, id) });
});
