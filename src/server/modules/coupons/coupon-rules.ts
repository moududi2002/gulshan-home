/** Pure coupon maths. Values always come from the coupon row, never from code. */

export type CouponTerms = {
  type: "flat" | "percent" | "free_delivery";
  amountPaisa: number | null;
  percentBps: number | null;
  maxDiscountPaisa: number | null;
};

/**
 * Discount on the items subtotal. A free-delivery coupon gives no item discount: it waives
 * the delivery fee instead (the small-order fee still applies). Never more than the subtotal.
 */
export function couponDiscount(
  c: CouponTerms,
  itemsSubtotalPaisa: number,
): { discountPaisa: number; freeDelivery: boolean } {
  if (c.type === "free_delivery") return { discountPaisa: 0, freeDelivery: true };
  let d =
    c.type === "flat"
      ? (c.amountPaisa ?? 0)
      : Math.floor((itemsSubtotalPaisa * (c.percentBps ?? 0)) / 10_000);
  if (c.maxDiscountPaisa !== null) d = Math.min(d, c.maxDiscountPaisa);
  return { discountPaisa: Math.max(0, Math.min(d, itemsSubtotalPaisa)), freeDelivery: false };
}

/** Codes are compared upper-case without spaces. */
export const normalizeCode = (code: string) => code.trim().toUpperCase();
