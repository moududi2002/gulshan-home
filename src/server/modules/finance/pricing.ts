import type { PricingSnapshot } from "../../db/schema/orders";

/** The values of one zone_pricing_rules version that pricing needs. */
export type ZonePricing = PricingSnapshot["zonePricingRule"];

export type PaymentMethodKey = "cod" | "bkash" | "nagad" | "sslcommerz" | "paystation";

export type OrderPricingInput = {
  /** Sum of line totals at current selling prices (after product-level promotions). */
  itemsSubtotalPaisa: number;
  /** Coupon discount on items. Cannot exceed the items subtotal. */
  discountPaisa: number;
  /** Coupon of type free_delivery waives the delivery fee (not the small-order fee). */
  freeDeliveryCoupon?: boolean;
  vatPaisa?: number;
  paymentMethod: PaymentMethodKey;
  /** Round COD totals to whole taka (system setting payments.codRoundToTaka). */
  codRoundToTaka: boolean;
};

export type OrderPricingResult = PricingSnapshot["breakdown"] & {
  /** Problems that stop checkout; empty = order can be placed. */
  blockers: ("below_min_order" | "cod_limit_exceeded")[];
};

/**
 * Whole-taka totals: cash (when the setting asks for it) and gateways that only accept whole
 * taka amounts (PayStation's payment_amount is an integer). The difference is its own line.
 */
export function roundsToTaka(method: PaymentMethodKey, codRoundToTaka: boolean): boolean {
  return method === "paystation" || (method === "cod" && codRoundToTaka);
}

function assertPaisa(name: string, v: number) {
  if (!Number.isSafeInteger(v) || v < 0)
    throw new RangeError(`${name} must be a non-negative integer paisa amount`);
}

/**
 * Computes the order total from a pricing rule version. Pure and deterministic:
 * the same rule and input always give the same result, so it can be re-checked later.
 *
 * Owner decisions (2026-12-18), all values come from the rule, never from code:
 * - Free delivery when items subtotal >= free_delivery_min_subtotal (৳1,500).
 * - Small-order fee when items subtotal < small_order_below_subtotal (৳500), even if delivery is free.
 * - Thresholds use the items subtotal before the coupon discount.
 * - Cash on delivery only up to cod_max_order_total (৳5,000) of the final total.
 */
export function computeOrderPricing(rule: ZonePricing, input: OrderPricingInput): OrderPricingResult {
  const vat = input.vatPaisa ?? 0;
  assertPaisa("itemsSubtotalPaisa", input.itemsSubtotalPaisa);
  assertPaisa("discountPaisa", input.discountPaisa);
  assertPaisa("vatPaisa", vat);
  if (input.discountPaisa > input.itemsSubtotalPaisa) {
    throw new RangeError("discount cannot exceed the items subtotal");
  }

  const subtotal = input.itemsSubtotalPaisa;
  const freeByThreshold =
    rule.freeDeliveryMinSubtotalPaisa !== null && subtotal >= rule.freeDeliveryMinSubtotalPaisa;
  const deliveryFeeWaived = freeByThreshold || input.freeDeliveryCoupon === true;
  const deliveryFeePaisa = deliveryFeeWaived ? 0 : rule.deliveryFeePaisa;
  const smallOrderFeePaisa =
    rule.smallOrderBelowSubtotalPaisa !== null && subtotal < rule.smallOrderBelowSubtotalPaisa
      ? rule.smallOrderFeePaisa
      : 0;

  const beforeRounding = subtotal - input.discountPaisa + deliveryFeePaisa + smallOrderFeePaisa + vat;
  let roundingPaisa = 0;
  if (roundsToTaka(input.paymentMethod, input.codRoundToTaka)) {
    // Round half up to the nearest whole taka; the difference is stored as its own line.
    roundingPaisa = Math.round(beforeRounding / 100) * 100 - beforeRounding;
  }
  const grandTotalPaisa = beforeRounding + roundingPaisa;

  const blockers: OrderPricingResult["blockers"] = [];
  if (subtotal < rule.minOrderSubtotalPaisa) blockers.push("below_min_order");
  if (
    input.paymentMethod === "cod" &&
    rule.codMaxOrderTotalPaisa !== null &&
    grandTotalPaisa > rule.codMaxOrderTotalPaisa
  ) {
    blockers.push("cod_limit_exceeded");
  }

  return {
    itemsSubtotalPaisa: subtotal,
    discountPaisa: input.discountPaisa,
    deliveryFeePaisa,
    deliveryFeeWaived,
    smallOrderFeePaisa,
    vatPaisa: vat,
    roundingPaisa,
    grandTotalPaisa,
    blockers,
  };
}

/** Builds the immutable snapshot stored on the order. */
export function buildPricingSnapshot(
  rule: ZonePricing,
  result: OrderPricingResult,
  coupon: PricingSnapshot["coupon"],
  now = new Date(),
): PricingSnapshot {
  const { blockers: _blockers, ...breakdown } = result;
  void _blockers;
  return {
    version: 1,
    computedAt: now.toISOString(),
    zonePricingRule: { ...rule },
    breakdown,
    coupon: coupon ?? null,
  };
}

/** How fees react when the items subtotal changes after checkout (setting `fulfilment_pricing`). */
export type FeeAdjustment = "never_increase" | "recompute";

/**
 * Re-prices an order after fulfilment changed its items (item not found, price or weight
 * change, substitution). Uses the SAME pricing rule version that was frozen at checkout.
 *
 * - `never_increase`: fees may drop with the new subtotal but never rise above what the
 *   customer accepted at checkout (missing items are our shortfall, not the customer's).
 * - `recompute`: fees follow the rule exactly at the new subtotal.
 *
 * The coupon discount is capped at the new subtotal. COD rounding is recomputed.
 */
export function repriceAfterFulfilment(
  rule: ZonePricing,
  checkout: PricingSnapshot["breakdown"],
  input: {
    itemsSubtotalPaisa: number;
    paymentMethod: PaymentMethodKey;
    codRoundToTaka: boolean;
    feeAdjustment: FeeAdjustment;
    /** The order used a free-delivery coupon: delivery stays waived. */
    freeDeliveryCoupon?: boolean;
  },
): Omit<OrderPricingResult, "blockers"> {
  const discountPaisa = Math.min(checkout.discountPaisa, input.itemsSubtotalPaisa);
  const fresh = computeOrderPricing(rule, {
    itemsSubtotalPaisa: input.itemsSubtotalPaisa,
    discountPaisa,
    freeDeliveryCoupon: input.freeDeliveryCoupon,
    paymentMethod: input.paymentMethod,
    codRoundToTaka: false,
  });
  const deliveryFeePaisa =
    input.feeAdjustment === "never_increase"
      ? Math.min(fresh.deliveryFeePaisa, checkout.deliveryFeePaisa)
      : fresh.deliveryFeePaisa;
  const smallOrderFeePaisa =
    input.feeAdjustment === "never_increase"
      ? Math.min(fresh.smallOrderFeePaisa, checkout.smallOrderFeePaisa)
      : fresh.smallOrderFeePaisa;
  const beforeRounding = input.itemsSubtotalPaisa - discountPaisa + deliveryFeePaisa + smallOrderFeePaisa;
  const roundingPaisa = roundsToTaka(input.paymentMethod, input.codRoundToTaka)
    ? Math.round(beforeRounding / 100) * 100 - beforeRounding
    : 0;
  return {
    itemsSubtotalPaisa: input.itemsSubtotalPaisa,
    discountPaisa,
    deliveryFeePaisa,
    deliveryFeeWaived: deliveryFeePaisa === 0,
    smallOrderFeePaisa,
    vatPaisa: 0,
    roundingPaisa,
    grandTotalPaisa: beforeRounding + roundingPaisa,
  };
}
