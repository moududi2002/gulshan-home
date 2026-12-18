import { describe, expect, it } from "vitest";
import { couponDiscount, normalizeCode } from "./coupon-rules";

const base = { amountPaisa: null, percentBps: null, maxDiscountPaisa: null };

describe("couponDiscount", () => {
  it("takes a flat amount off, never more than the items", () => {
    expect(couponDiscount({ ...base, type: "flat", amountPaisa: 10_000 }, 50_000)).toEqual({
      discountPaisa: 10_000,
      freeDelivery: false,
    });
    expect(couponDiscount({ ...base, type: "flat", amountPaisa: 10_000 }, 4_000).discountPaisa).toBe(4_000);
  });
  it("takes a percentage off, rounded down and capped", () => {
    expect(couponDiscount({ ...base, type: "percent", percentBps: 1_000 }, 123_45).discountPaisa).toBe(1_234);
    expect(
      couponDiscount({ ...base, type: "percent", percentBps: 2_000, maxDiscountPaisa: 15_000 }, 200_000)
        .discountPaisa,
    ).toBe(15_000);
  });
  it("waives delivery instead of discounting items", () => {
    expect(couponDiscount({ ...base, type: "free_delivery" }, 80_000)).toEqual({
      discountPaisa: 0,
      freeDelivery: true,
    });
  });
  it("normalises codes", () => {
    expect(normalizeCode("  welcome10 ")).toBe("WELCOME10");
  });
});
