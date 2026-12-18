import { handleWithParams, json, parseParam } from "@/server/http/handler";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { getCustomerTracking } from "@/server/modules/delivery/tracking.service";
import { customerWith } from "@/server/modules/orders/customer-route";

/** GET: where the rider is, only while the customer's own order is on the way. */
export const GET = handleWithParams<{ id: string }>(async (req, _meta, params) => {
  const id = parseParam(params.id, idParam);
  const { db, principal } = await customerWith(req, "order:read");
  return json({ tracking: await getCustomerTracking(db, principal.userId, id) });
});
