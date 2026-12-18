import { describe, expect, it } from "vitest";
import {
  buildPricingSnapshot,
  computeOrderPricing,
  roundsToTaka,
  repriceAfterFulfilment,
  type ZonePricing,
} from "./pricing";

// Owner's launch values (2026-12-18), in paisa.
const RULE: ZonePricing = {
  id: "rule-1",
  deliveryFeePaisa: 6_000,
  freeDeliveryMinSubtotalPaisa: 150_000,
  smallOrderBelowSubtotalPaisa: 50_000,
  smallOrderFeePaisa: 3_000,
  minOrderSubtotalPaisa: 0,
  codMaxOrderTotalPaisa: 500_000,
};
const base = { discountPaisa: 0, paymentMethod: "bkash" as const, codRoundToTaka: true };

describe("computeOrderPricing", () => {
  it("charges ৳60 delivery below ৳1,500", () => {
    const r = computeOrderPricing(RULE, { ...base, itemsSubtotalPaisa: 100_000 });
    expect(r).toMatchObject({
      deliveryFeePaisa: 6_000,
      smallOrderFeePaisa: 0,
      grandTotalPaisa: 106_000,
      blockers: [],
    });
  });

  it("makes delivery free at exactly ৳1,500 and above", () => {
    expect(computeOrderPricing(RULE, { ...base, itemsSubtotalPaisa: 150_000 }).deliveryFeePaisa).toBe(0);
    expect(computeOrderPricing(RULE, { ...base, itemsSubtotalPaisa: 149_999 }).deliveryFeePaisa).toBe(6_000);
  });

  it("adds ৳30 small-order fee below ৳500 only", () => {
    expect(computeOrderPricing(RULE, { ...base, itemsSubtotalPaisa: 49_999 }).smallOrderFeePaisa).toBe(3_000);
    expect(computeOrderPricing(RULE, { ...base, itemsSubtotalPaisa: 50_000 }).smallOrderFeePaisa).toBe(0);
  });

  it("keeps the small-order fee when delivery is free (coupon)", () => {
    const r = computeOrderPricing(RULE, { ...base, itemsSubtotalPaisa: 30_000, freeDeliveryCoupon: true });
    expect(r).toMatchObject({
      deliveryFeePaisa: 0,
      deliveryFeeWaived: true,
      smallOrderFeePaisa: 3_000,
      grandTotalPaisa: 33_000,
    });
  });

  it("uses the subtotal before the coupon for thresholds", () => {
    const r = computeOrderPricing(RULE, { ...base, itemsSubtotalPaisa: 160_000, discountPaisa: 20_000 });
    expect(r).toMatchObject({ deliveryFeePaisa: 0, grandTotalPaisa: 140_000 });
  });

  it("blocks cash on delivery above ৳5,000 but allows online payment", () => {
    expect(
      computeOrderPricing(RULE, { ...base, paymentMethod: "cod", itemsSubtotalPaisa: 500_000 }).blockers,
    ).toEqual([]);
    expect(
      computeOrderPricing(RULE, { ...base, paymentMethod: "cod", itemsSubtotalPaisa: 500_100 }).blockers,
    ).toEqual(["cod_limit_exceeded"]);
    expect(computeOrderPricing(RULE, { ...base, itemsSubtotalPaisa: 900_000 }).blockers).toEqual([]);
  });

  it("rounds COD totals to whole taka and records the rounding line", () => {
    const r = computeOrderPricing(RULE, { ...base, paymentMethod: "cod", itemsSubtotalPaisa: 100_050 });
    expect(r.roundingPaisa).toBe(50);
    expect(r.grandTotalPaisa).toBe(106_100);
    const online = computeOrderPricing(RULE, { ...base, itemsSubtotalPaisa: 100_050 });
    expect(online.roundingPaisa).toBe(0);
  });

  it("always satisfies the database total identity", () => {
    for (const sub of [1, 49_999, 50_000, 120_345, 150_000, 499_999]) {
      for (const pm of ["cod", "bkash"] as const) {
        const r = computeOrderPricing(RULE, {
          ...base,
          paymentMethod: pm,
          itemsSubtotalPaisa: sub,
          discountPaisa: Math.floor(sub / 10),
        });
        expect(r.grandTotalPaisa).toBe(
          r.itemsSubtotalPaisa -
            r.discountPaisa +
            r.deliveryFeePaisa +
            r.smallOrderFeePaisa +
            r.vatPaisa +
            r.roundingPaisa,
        );
      }
    }
  });

  it("enforces a minimum order when configured, and no-fee rules when thresholds are null", () => {
    const rule = {
      ...RULE,
      minOrderSubtotalPaisa: 20_000,
      freeDeliveryMinSubtotalPaisa: null,
      smallOrderBelowSubtotalPaisa: null,
    };
    expect(computeOrderPricing(rule, { ...base, itemsSubtotalPaisa: 10_000 }).blockers).toEqual([
      "below_min_order",
    ]);
    const big = computeOrderPricing(rule, { ...base, itemsSubtotalPaisa: 10_000_000 });
    expect(big.deliveryFeePaisa).toBe(6_000);
    expect(big.smallOrderFeePaisa).toBe(0);
  });

  it("rejects floats, negatives and discounts larger than the subtotal", () => {
    expect(() => computeOrderPricing(RULE, { ...base, itemsSubtotalPaisa: 10.5 })).toThrow(RangeError);
    expect(() => computeOrderPricing(RULE, { ...base, itemsSubtotalPaisa: -1 })).toThrow(RangeError);
    expect(() => computeOrderPricing(RULE, { ...base, itemsSubtotalPaisa: 100, discountPaisa: 101 })).toThrow(
      RangeError,
    );
  });

  it("builds a snapshot with the rule values and breakdown, without blockers", () => {
    const r = computeOrderPricing(RULE, { ...base, itemsSubtotalPaisa: 100_000 });
    const snap = buildPricingSnapshot(RULE, r, null, new Date("2026-12-18T00:00:00Z"));
    expect(snap.zonePricingRule).toEqual(RULE);
    expect(snap.breakdown.grandTotalPaisa).toBe(106_000);
    expect("blockers" in snap.breakdown).toBe(false);
  });
});

describe("re-pricing after fulfilment", () => {
  const rule = {
    id: "r",
    deliveryFeePaisa: 6_000,
    freeDeliveryMinSubtotalPaisa: 150_000,
    smallOrderBelowSubtotalPaisa: 50_000,
    smallOrderFeePaisa: 3_000,
    minOrderSubtotalPaisa: 0,
    codMaxOrderTotalPaisa: 500_000,
  };
  const checkoutFree = computeOrderPricing(rule, {
    itemsSubtotalPaisa: 160_000,
    discountPaisa: 0,
    paymentMethod: "cod",
    codRoundToTaka: true,
  });

  it("never adds fees when items go missing (never_increase)", () => {
    const r = repriceAfterFulfilment(rule, checkoutFree, {
      itemsSubtotalPaisa: 40_000,
      paymentMethod: "cod",
      codRoundToTaka: true,
      feeAdjustment: "never_increase",
    });
    expect(r).toMatchObject({ deliveryFeePaisa: 0, smallOrderFeePaisa: 0, grandTotalPaisa: 40_000 });
  });

  it("follows the rule exactly with recompute", () => {
    const r = repriceAfterFulfilment(rule, checkoutFree, {
      itemsSubtotalPaisa: 40_000,
      paymentMethod: "cod",
      codRoundToTaka: true,
      feeAdjustment: "recompute",
    });
    expect(r).toMatchObject({ deliveryFeePaisa: 6_000, smallOrderFeePaisa: 3_000, grandTotalPaisa: 49_000 });
  });

  it("lets fees fall when the subtotal crosses a threshold the other way", () => {
    const small = computeOrderPricing(rule, {
      itemsSubtotalPaisa: 45_000,
      discountPaisa: 0,
      paymentMethod: "cod",
      codRoundToTaka: true,
    });
    const r = repriceAfterFulfilment(rule, small, {
      itemsSubtotalPaisa: 52_040,
      paymentMethod: "cod",
      codRoundToTaka: true,
      feeAdjustment: "never_increase",
    });
    expect(r.smallOrderFeePaisa).toBe(0);
    expect(r.deliveryFeePaisa).toBe(6_000);
    expect(r.roundingPaisa).toBe(-40); // ৳580.40 → ৳580
    expect(r.grandTotalPaisa).toBe(58_000);
  });
});

describe("online payment rounding (PayStation takes whole taka)", () => {
  it("rounds PayStation totals to whole taka even when cash rounding is off", () => {
    const r = computeOrderPricing(RULE, {
      itemsSubtotalPaisa: 14_050,
      discountPaisa: 0,
      paymentMethod: "paystation",
      codRoundToTaka: false,
    });
    expect(r.grandTotalPaisa % 100).toBe(0);
    expect(r.grandTotalPaisa - r.roundingPaisa).toBe(14_050 + r.deliveryFeePaisa + r.smallOrderFeePaisa);
    expect(roundsToTaka("paystation", false)).toBe(true);
    expect(roundsToTaka("cod", false)).toBe(false);
    expect(roundsToTaka("bkash", true)).toBe(false);
  });

  it("never applies the cash limit to online payment", () => {
    const r = computeOrderPricing(RULE, {
      itemsSubtotalPaisa: 900_000,
      discountPaisa: 0,
      paymentMethod: "paystation",
      codRoundToTaka: true,
    });
    expect(r.blockers).not.toContain("cod_limit_exceeded");
  });
});
