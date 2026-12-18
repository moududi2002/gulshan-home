import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { writeAudit } from "../../audit/audit";
import { sha256 } from "../../auth/crypto";
import type { Database, DbOrTx, Transaction } from "../../db/client";
import { pgErrorOf } from "../../db/errors";
import {
  addresses,
  cartItems,
  carts,
  categories,
  deliverySlots,
  orderItems,
  orderNumberCounters,
  orders,
  orderStatusHistory,
  outboxEvents,
  payments,
  products,
  productVariants,
  serviceZones,
  sourcingRequests,
  storeOffers,
  stores,
} from "../../db/schema";
import type { AddressSnapshot } from "../../db/schema/orders";
import { serverEnv } from "../../env";
import type { RequestMeta } from "../../http/context";
import { AppError } from "../../http/errors";
import { priceOrder } from "../finance/finance.service";
import { checkCoupon, recordRedemption } from "../coupons/coupons.service";
import { getSetting } from "../settings/settings.service";
import { dhakaDayStart, isBookable } from "../zones/slots";
import { allocateLines, type AllocationOffer } from "./allocation";
import type { CheckoutInput } from "./checkout.schema";

/**
 * Turns the customer's cart into an order in ONE transaction (ecommerce skill §4):
 * revalidate cart → check address and slot → allocate stores and reserve stock → price with
 * the zone pricing version in force → create order, lines, sourcing requests, status history,
 * payment record and outbox event → empty the cart. Any failure rolls everything back.
 */

/**
 * Methods that can take an order right now: cash, and PayStation once its merchant credentials
 * are configured (ADR 0020). bKash, Nagad and SSLCommerz have no direct integration.
 */
export function livePaymentMethods(): Set<string> {
  const live = new Set<string>(["cod"]);
  if (serverEnv().PAYSTATION_MODE) live.add("paystation");
  return live;
}

export type CheckoutResult = {
  order: { id: string; orderNo: string; status: string; grandTotalPaisa: number; paymentMethod: string };
  /** True when this request repeated an earlier one with the same idempotency key. */
  replayed: boolean;
};

const storedKey = (userId: string, key: string) => `checkout:${sha256(`${userId}:${key}`)}`;

async function existingOrder(db: DbOrTx, key: string): Promise<CheckoutResult | null> {
  const [o] = await db
    .select({
      id: orders.id,
      orderNo: orders.orderNo,
      status: orders.status,
      grandTotalPaisa: orders.grandTotalPaisa,
      paymentMethod: orders.paymentMethod,
    })
    .from(orders)
    .where(eq(orders.idempotencyKey, key));
  return o ? { order: o, replayed: true } : null;
}

/** GH-YYMMDD-NNNN, counted per Dhaka calendar day. */
async function nextOrderNo(tx: DbOrTx, now: Date): Promise<string> {
  const dayStart = dhakaDayStart(now);
  const local = new Date(dayStart.getTime() + 6 * 3600_000 + 3600_000); // safely inside the local day
  const day = local.toISOString().slice(0, 10);
  const [row] = await tx
    .insert(orderNumberCounters)
    .values({ day, lastValue: 1 })
    .onConflictDoUpdate({
      target: orderNumberCounters.day,
      set: { lastValue: sql`${orderNumberCounters.lastValue} + 1` },
    })
    .returning({ n: orderNumberCounters.lastValue });
  return `GH-${day.slice(2).replaceAll("-", "")}-${String(row.n).padStart(4, "0")}`;
}

async function checkAsapOpen(tx: DbOrTx, now: Date) {
  const [modes, hours] = await Promise.all([
    getSetting(tx, "delivery_modes"),
    getSetting(tx, "operating_hours"),
  ]);
  if (!modes.asapEnabled)
    throw new AppError("bad_request", "ASAP delivery is not available right now. Please pick a slot.");
  const minutesNow = Math.floor((now.getTime() - dhakaDayStart(now).getTime()) / 60_000);
  const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
  if (minutesNow < toMin(hours.open) || minutesNow + modes.asapTargetMinutes > toMin(hours.close)) {
    throw new AppError(
      "bad_request",
      "ASAP delivery is only available during opening hours. Please pick a slot.",
    );
  }
}

export async function placeOrder(
  db: Database,
  userId: string,
  input: CheckoutInput,
  meta: RequestMeta,
  now = new Date(),
): Promise<CheckoutResult> {
  const key = storedKey(userId, input.idempotencyKey);
  const earlier = await existingOrder(db, key);
  if (earlier) return earlier;

  const { enabledMethods, codRoundToTaka } = await getSetting(db, "payments");
  if (!enabledMethods.includes(input.paymentMethod)) {
    throw new AppError("bad_request", "This payment method is not offered.");
  }
  if (!livePaymentMethods().has(input.paymentMethod)) {
    throw new AppError(
      "service_unavailable",
      "Online payment is not available yet. Please choose cash on delivery.",
    );
  }

  try {
    return await db.transaction((tx) => placeOrderTx(tx, userId, key, input, codRoundToTaka, meta, now));
  } catch (err) {
    // Two identical requests raced: the loser hits the unique idempotency key.
    if (pgErrorOf(err)?.constraint === "orders_idempotency_key_uq") {
      const won = await existingOrder(db, key);
      if (won) return won;
    }
    throw err;
  }
}

async function placeOrderTx(
  tx: Transaction,
  userId: string,
  key: string,
  input: CheckoutInput,
  codRoundToTaka: boolean,
  meta: RequestMeta,
  now: Date,
): Promise<CheckoutResult> {
  // 1. Lock the cart: one checkout per customer at a time.
  const [cart] = await tx.select().from(carts).where(eq(carts.userId, userId)).for("update");
  const again = await existingOrder(tx, key);
  if (again) return again;
  if (!cart) throw new AppError("bad_request", "Your cart is empty.");

  const lines = await tx
    .select({
      variantId: cartItems.variantId,
      quantity: cartItems.quantity,
      substitutionPreference: cartItems.substitutionPreference,
      substituteVariantId: cartItems.substituteVariantId,
      productId: products.id,
      nameEn: products.nameEn,
      label: productVariants.label,
      sku: productVariants.sku,
      soldBy: productVariants.soldBy,
      netQty: productVariants.netQty,
      unit: productVariants.unit,
      pricePaisa: productVariants.pricePaisa,
      maxPerOrder: productVariants.maxPerOrder,
      sellable: sql<boolean>`(${productVariants.isActive} and ${productVariants.deletedAt} is null
        and ${products.isActive} and ${products.deletedAt} is null
        and ${categories.isActive} and ${categories.deletedAt} is null)`,
    })
    .from(cartItems)
    .innerJoin(productVariants, eq(productVariants.id, cartItems.variantId))
    .innerJoin(products, eq(products.id, productVariants.productId))
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(eq(cartItems.cartId, cart.id))
    .orderBy(asc(cartItems.createdAt), asc(cartItems.id));
  if (lines.length === 0) throw new AppError("bad_request", "Your cart is empty.");
  const unavailable = lines.filter((l) => !l.sellable || l.quantity > l.maxPerOrder).map((l) => l.variantId);
  if (unavailable.length) {
    throw new AppError("conflict", "Some items in your cart need attention.", undefined, {
      reason: "cart_invalid",
      variantIds: unavailable,
    });
  }

  // 2. Address: the customer's own, in an active zone.
  const [addr] = await tx
    .select({ a: addresses, zoneCode: serviceZones.code, zoneActive: serviceZones.isActive })
    .from(addresses)
    .innerJoin(serviceZones, eq(serviceZones.id, addresses.zoneId))
    .where(and(eq(addresses.id, input.addressId), eq(addresses.userId, userId), isNull(addresses.deletedAt)));
  if (!addr) throw new AppError("not_found", "Address not found.");
  if (!addr.zoneActive)
    throw new AppError("bad_request", "We do not deliver to this address's area right now.");
  const zoneId = addr.a.zoneId;

  // 3. Delivery time: book one place in the slot, or check ASAP is open.
  let slot: typeof deliverySlots.$inferSelect | null = null;
  if (input.deliveryType === "scheduled") {
    const modes = await getSetting(tx, "delivery_modes");
    [slot] = await tx.select().from(deliverySlots).where(eq(deliverySlots.id, input.slotId!)).for("update");
    if (!slot || slot.zoneId !== zoneId || !slot.isActive)
      throw new AppError("bad_request", "This delivery slot is not available for your address.");
    if (!isBookable(slot.startsAt, now, modes.slotCutoffMinutes)) {
      throw new AppError("conflict", "This delivery slot has closed. Please pick another.", undefined, {
        reason: "slot_closed",
      });
    }
    if (slot.booked >= slot.capacity) {
      throw new AppError("conflict", "This delivery slot is full. Please pick another.", undefined, {
        reason: "slot_full",
      });
    }
    await tx
      .update(deliverySlots)
      .set({ booked: sql`${deliverySlots.booked} + 1` })
      .where(eq(deliverySlots.id, slot.id));
  } else {
    await checkAsapOpen(tx, now);
  }

  // 4. Stores and stock: lock candidate offers, allocate, reserve.
  const variantIds = lines.map((l) => l.variantId);
  const offerRows = await tx
    .select({
      offerId: storeOffers.id,
      storeId: storeOffers.storeId,
      variantId: storeOffers.variantId,
      stockQty: storeOffers.stockQty,
      reservedQty: storeOffers.reservedQty,
      costPricePaisa: storeOffers.costPricePaisa,
    })
    .from(storeOffers)
    .innerJoin(stores, eq(stores.id, storeOffers.storeId))
    .where(
      and(
        inArray(storeOffers.variantId, variantIds),
        eq(storeOffers.isActive, true),
        eq(stores.status, "active"),
        eq(stores.zoneId, zoneId),
      ),
    )
    .orderBy(asc(storeOffers.id))
    .for("update", { of: storeOffers });
  const offers: AllocationOffer[] = offerRows.map((o) => ({ ...o, freeQty: o.stockQty - o.reservedQty }));
  const { maxStoresPerOrder } = await getSetting(tx, "sourcing");
  const allocation = allocateLines(lines, offers, maxStoresPerOrder);
  if (allocation.missing.length) {
    throw new AppError("conflict", "Some items are out of stock in your area.", undefined, {
      reason: "out_of_stock",
      variantIds: allocation.missing,
    });
  }
  for (const line of lines) {
    const o = allocation.assignments.get(line.variantId)!;
    await tx
      .update(storeOffers)
      .set({ reservedQty: sql`${storeOffers.reservedQty} + ${line.quantity}` })
      .where(eq(storeOffers.id, o.offerId));
  }

  // 5. Price with the configuration in force now, and compare with what the customer saw.
  const itemsSubtotalPaisa = lines.reduce((s, l) => s + l.pricePaisa * l.quantity, 0);
  const applied = input.couponCode
    ? await checkCoupon(tx, { code: input.couponCode, userId, zoneId, itemsSubtotalPaisa, lock: true }, now)
    : null;
  const priced = await priceOrder(
    tx,
    zoneId,
    {
      itemsSubtotalPaisa,
      discountPaisa: applied?.discountPaisa ?? 0,
      freeDeliveryCoupon: applied?.freeDelivery ?? false,
      paymentMethod: input.paymentMethod,
      codRoundToTaka,
    },
    applied
      ? {
          id: applied.coupon.id,
          code: applied.coupon.code,
          type: applied.coupon.type,
          discountPaisa: applied.discountPaisa,
        }
      : null,
    now,
  );
  const { result } = priced;
  if (result.blockers.includes("below_min_order")) {
    throw new AppError(
      "bad_request",
      "Your order is below the minimum order amount for this area.",
      undefined,
      {
        reason: "below_min_order",
        minOrderSubtotalPaisa: priced.snapshot.zonePricingRule.minOrderSubtotalPaisa,
      },
    );
  }
  if (result.blockers.includes("cod_limit_exceeded")) {
    throw new AppError(
      "bad_request",
      "Cash on delivery is not available for this order amount. Please pay online.",
      undefined,
      {
        reason: "cod_limit_exceeded",
        codMaxOrderTotalPaisa: priced.snapshot.zonePricingRule.codMaxOrderTotalPaisa,
      },
    );
  }
  if (result.grandTotalPaisa !== input.expectedTotalPaisa) {
    throw new AppError(
      "conflict",
      "Your order total has changed. Please review it and confirm again.",
      undefined,
      {
        reason: "total_changed",
        expectedTotalPaisa: input.expectedTotalPaisa,
        grandTotalPaisa: result.grandTotalPaisa,
        breakdown: priced.snapshot.breakdown,
      },
    );
  }

  // 6. The order and everything that hangs off it.
  const status = input.paymentMethod === "cod" ? "placed" : "pending_payment";
  const a = addr.a;
  const addressSnapshot: AddressSnapshot = {
    recipientName: a.recipientName,
    recipientPhone: a.recipientPhone,
    zoneCode: addr.zoneCode,
    road: a.road,
    house: a.house,
    flat: a.flat,
    floor: a.floor,
    landmark: a.landmark,
    deliveryNote: a.deliveryNote,
    lat: a.lat,
    lng: a.lng,
  };
  const [order] = await tx
    .insert(orders)
    .values({
      orderNo: await nextOrderNo(tx, now),
      userId,
      zoneId,
      addressId: a.id,
      addressSnapshot,
      deliveryType: input.deliveryType,
      slotId: slot?.id ?? null,
      slotStartsAt: slot?.startsAt ?? null,
      slotEndsAt: slot?.endsAt ?? null,
      status,
      paymentMethod: input.paymentMethod,
      subtotalPaisa: result.itemsSubtotalPaisa,
      discountPaisa: result.discountPaisa,
      deliveryFeePaisa: result.deliveryFeePaisa,
      smallOrderFeePaisa: result.smallOrderFeePaisa,
      vatPaisa: result.vatPaisa,
      roundingPaisa: result.roundingPaisa,
      grandTotalPaisa: result.grandTotalPaisa,
      couponId: applied?.coupon.id ?? null,
      zonePricingRuleId: priced.zonePricingRuleId,
      pricingSnapshot: priced.snapshot,
      customerNote: input.customerNote ?? null,
      idempotencyKey: key,
      placedAt: now,
    })
    .returning();

  const storeIds = [...new Set([...allocation.assignments.values()].map((o) => o.storeId))].sort();
  const { storeAcceptMinutes } = await getSetting(tx, "sla_timers");
  const requests = await tx
    .insert(sourcingRequests)
    .values(
      storeIds.map((storeId) => ({
        orderId: order.id,
        storeId,
        slaDueAt: new Date(now.getTime() + storeAcceptMinutes * 60_000),
      })),
    )
    .returning({ id: sourcingRequests.id, storeId: sourcingRequests.storeId });
  const requestBy = new Map(requests.map((r) => [r.storeId, r.id]));

  await tx.insert(orderItems).values(
    lines.map((l) => {
      const o = allocation.assignments.get(l.variantId)!;
      return {
        orderId: order.id,
        productId: l.productId,
        variantId: l.variantId,
        storeId: o.storeId,
        storeOfferId: o.offerId,
        sourcingRequestId: requestBy.get(o.storeId)!,
        nameSnapshot: l.nameEn,
        variantLabelSnapshot: l.label,
        skuSnapshot: l.sku,
        soldBy: l.soldBy,
        unitPricePaisa: l.pricePaisa,
        quantity: l.quantity,
        estimatedWeightG: l.soldBy === "weight" ? estimatedGrams(l.netQty, l.unit, l.quantity) : null,
        lineTotalPaisa: l.pricePaisa * l.quantity,
        costPricePaisa: o.costPricePaisa,
        fulfilmentStatus: "allocated" as const,
        substitutionPreference: l.substitutionPreference,
        substituteVariantId: l.substitutionPreference === "specific_item" ? l.substituteVariantId : null,
      };
    }),
  );

  if (applied) {
    // For a free-delivery coupon the value given is the fee it waived (zero above the free threshold).
    const rule = priced.snapshot.zonePricingRule;
    const freeAnyway =
      rule.freeDeliveryMinSubtotalPaisa !== null && itemsSubtotalPaisa >= rule.freeDeliveryMinSubtotalPaisa;
    const value = applied.freeDelivery ? (freeAnyway ? 0 : rule.deliveryFeePaisa) : applied.discountPaisa;
    await recordRedemption(tx, applied, userId, order.id, value);
  }
  await tx.insert(orderStatusHistory).values({
    orderId: order.id,
    fromStatus: null,
    toStatus: status,
    actorUserId: userId,
    actorRole: "customer",
    reason: "checkout",
  });
  await tx.insert(payments).values({
    orderId: order.id,
    provider: input.paymentMethod,
    amountPaisa: result.grandTotalPaisa,
    status: input.paymentMethod === "cod" ? "pending" : "initiated",
    idempotencyKey: `${key}:payment:1`,
  });
  await tx.insert(outboxEvents).values({
    eventType: "order.placed",
    aggregateType: "order",
    aggregateId: order.id,
    payload: { orderId: order.id, orderNo: order.orderNo, status, storeIds },
  });
  await writeAudit(tx, {
    action: "order.placed",
    actorUserId: userId,
    actorRole: "customer",
    targetType: "order",
    targetId: order.id,
    after: {
      orderNo: order.orderNo,
      status,
      grandTotalPaisa: order.grandTotalPaisa,
      paymentMethod: order.paymentMethod,
    },
    ip: meta.ip,
    userAgent: meta.userAgent,
    requestId: meta.requestId,
  });

  // 7. Empty the cart (it commits together with the order).
  await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));

  return {
    order: {
      id: order.id,
      orderNo: order.orderNo,
      status: order.status,
      grandTotalPaisa: order.grandTotalPaisa,
      paymentMethod: order.paymentMethod,
    },
    replayed: false,
  };
}

/** Weight estimate in grams for weighed items (final weight is set after weighing). */
function estimatedGrams(netQty: number, unit: string, quantity: number): number | null {
  if (unit === "g") return netQty * quantity;
  if (unit === "kg") return netQty * 1000 * quantity;
  return null;
}
