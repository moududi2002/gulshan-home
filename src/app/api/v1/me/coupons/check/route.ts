import { eq } from "drizzle-orm";
import { serviceZones } from "@/server/db/schema";
import { assertSameOrigin, handle, json, parseJson } from "@/server/http/handler";
import { AppError } from "@/server/http/errors";
import { consumeRateLimit } from "@/server/http/rate-limit";
import { getCartView } from "@/server/modules/cart/cart.service";
import { couponCheckInput } from "@/server/modules/coupons/coupons.schema";
import { checkCoupon } from "@/server/modules/coupons/coupons.service";
import { customerWith } from "@/server/modules/orders/customer-route";

/**
 * POST { code }: what a code would take off the signed-in customer's current cart.
 * Checkout checks the code again; this is only a preview. Rate limited against guessing.
 */
export const POST = handle(async (req) => {
  assertSameOrigin(req);
  const { db, principal } = await customerWith(req, "order:create");
  await consumeRateLimit(db, { key: `coupon:check:user:${principal.userId}`, limit: 20, windowSeconds: 600 });
  const { code } = await parseJson(req, couponCheckInput);
  const cart = await getCartView(db, { userId: principal.userId });
  if (!cart.zone) throw new AppError("bad_request", "Choose your delivery area first.");
  const [zone] = await db.select().from(serviceZones).where(eq(serviceZones.code, cart.zone.code));
  const applied = await checkCoupon(db, {
    code,
    userId: principal.userId,
    zoneId: zone.id,
    itemsSubtotalPaisa: cart.itemsSubtotalPaisa,
  });
  return json({
    coupon: { code: applied.coupon.code, type: applied.coupon.type, description: applied.coupon.description },
    discountPaisa: applied.discountPaisa,
    freeDelivery: applied.freeDelivery,
  });
});
