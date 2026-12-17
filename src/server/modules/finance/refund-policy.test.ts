import { describe, expect, it } from "vitest";
import { refundNeedsApproval } from "./refund-policy";

describe("refundNeedsApproval", () => {
  it("needs approval only strictly above ৳1,000", () => {
    expect(refundNeedsApproval(100_000, 100_000)).toBe(false);
    expect(refundNeedsApproval(100_001, 100_000)).toBe(true);
  });
  it("rejects zero, negative and fractional amounts", () => {
    expect(() => refundNeedsApproval(0, 100_000)).toThrow(RangeError);
    expect(() => refundNeedsApproval(-5, 100_000)).toThrow(RangeError);
    expect(() => refundNeedsApproval(1.5, 100_000)).toThrow(RangeError);
  });
});
