import { assertSameOrigin, handle, json, parseJson } from "@/server/http/handler";
import { consumeRateLimit } from "@/server/http/rate-limit";
import { checkoutInput } from "@/server/modules/orders/checkout.schema";
import { placeOrder } from "@/server/modules/orders/checkout.service";
import { customerWith } from "@/server/modules/orders/customer-route";

/**
 * POST: place an order from the signed-in customer's cart.
 * 201 = new order, 200 = repeat of an earlier request with the same idempotency key.
 * 409 with `details.reason` (`total_changed`, `out_of_stock`, `slot_full`, …) = nothing was created.
 */
export const POST = handle(async (req, meta) => {
  assertSameOrigin(req);
  const { db, principal } = await customerWith(req, "order:create");
  await consumeRateLimit(db, { key: `checkout:user:${principal.userId}`, limit: 10, windowSeconds: 60 });
  const input = await parseJson(req, checkoutInput);
  const result = await placeOrder(db, principal.userId, input, meta);
  return json(result, { status: result.replayed ? 200 : 201 });
});
