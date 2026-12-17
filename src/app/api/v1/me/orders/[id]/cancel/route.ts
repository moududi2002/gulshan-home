import { assertSameOrigin, handleWithParams, json, parseJson, parseParam } from "@/server/http/handler";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { customerWith } from "@/server/modules/orders/customer-route";
import { customerCancelInput } from "@/server/modules/orders/transition.schema";
import { transitionOrder } from "@/server/modules/orders/transition.service";

/** POST: the customer cancels their own order (only before the stores start sourcing). */
export const POST = handleWithParams<{ id: string }>(async (req, meta, params) => {
  const id = parseParam(params.id, idParam);
  assertSameOrigin(req);
  const { db, principal } = await customerWith(req, "order:cancel");
  const input = await parseJson(req, customerCancelInput);
  const order = await transitionOrder(
    db,
    { kind: "customer", userId: principal.userId },
    id,
    { to: "cancelled", ...input },
    meta,
  );
  return json({ order });
});
