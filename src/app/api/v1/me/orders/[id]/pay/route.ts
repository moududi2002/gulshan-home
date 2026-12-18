import { assertSameOrigin, handleWithParams, json, parseParam } from "@/server/http/handler";
import { consumeRateLimit } from "@/server/http/rate-limit";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { customerWith } from "@/server/modules/orders/customer-route";
import { getPaystationGateway, startPaystationPayment } from "@/server/modules/payments/paystation.service";

/** POST: opens (or reopens) PayStation's payment page for the customer's unpaid order. */
export const POST = handleWithParams<{ id: string }>(async (req, _meta, params) => {
  const id = parseParam(params.id, idParam);
  assertSameOrigin(req);
  const { db, principal } = await customerWith(req, "order:create");
  await consumeRateLimit(db, { key: `pay:${principal.userId}`, limit: 10, windowSeconds: 600 });
  const { paymentUrl } = await startPaystationPayment(db, getPaystationGateway(), principal.userId, id);
  return json({ paymentUrl });
});
