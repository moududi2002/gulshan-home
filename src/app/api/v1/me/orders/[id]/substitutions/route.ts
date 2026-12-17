import { handleWithParams, json, parseParam } from "@/server/http/handler";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { customerWith } from "@/server/modules/orders/customer-route";
import { listOrderSubstitutions } from "@/server/modules/sourcing/substitution.service";

/** GET: substitutes and price changes proposed on the customer's own order. */
export const GET = handleWithParams<{ id: string }>(async (req, _meta, params) => {
  const id = parseParam(params.id, idParam);
  const { db, principal } = await customerWith(req, "order:read");
  return json(await listOrderSubstitutions(db, principal.userId, id));
});
