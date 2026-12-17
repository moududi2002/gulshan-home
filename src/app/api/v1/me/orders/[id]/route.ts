import { handleWithParams, json, parseParam } from "@/server/http/handler";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { customerWith } from "@/server/modules/orders/customer-route";
import { getMyOrder } from "@/server/modules/orders/orders.query";

/** GET: one of the customer's own orders with its lines and status timeline. */
export const GET = handleWithParams<{ id: string }>(async (req, _meta, params) => {
  const id = parseParam(params.id, idParam);
  const { db, principal } = await customerWith(req, "order:read");
  return json({ order: await getMyOrder(db, principal.userId, id) });
});
